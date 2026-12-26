import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { MAX_VIDEO_BYTES, PART_BYTES } from "../src/shared/types";
import { FakeInstagram } from "./fake-instagram";
import { env, freshDatabase, json, link, send, session } from "./helpers";

let open: Awaited<ReturnType<typeof session>>;
let fake: FakeInstagram;
let ana: string;
let bea: string;
beforeEach(async () => {
  await freshDatabase();
  open = await session();
  fake = new FakeInstagram().install();
  ana = await link(open, "ana");
  bea = await link(open, "bea");
});
afterEach(() => vi.unstubAllGlobals());

/** Contenido con la cabecera de un MP4 y bytes reconocibles detrás. */
function mp4(size: number, seed = 1): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 997) bytes[i] = (i * seed) % 251;
  bytes.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
  return bytes;
}

async function upload(account: string, bytes = mp4(100), filename = "v.mp4") {
  const { id } = await json(open(`/api/accounts/${account}/posts`, send("POST", { filename, size: bytes.length })));
  const parts = [];
  for (let n = 1; (n - 1) * PART_BYTES < bytes.length; n++) {
    const body = bytes.slice((n - 1) * PART_BYTES, n * PART_BYTES);
    parts.push(await json(open(`/api/posts/${id}/parts/${n}`, { method: "PUT", body })));
  }
  return { id: id as string, response: await open(`/api/posts/${id}/complete`, send("POST", { parts })) };
}
const detail = (account: string) => json(open(`/api/accounts/${account}`));
const find = async (account: string, id: string) => (await detail(account)).posts.find((p: any) => p.id === id);
const FUTURE = Date.now() + 86_400_000;

describe("subir", () => {
  test("a video larger than one part arrives identical, only in its account", async () => {
    const bytes = mp4(PART_BYTES + 12_345, 7);
    const { id, response } = await upload(ana, bytes);
    expect(response.status).toBe(200);
    const stored = new Uint8Array(await (await env.VIDEOS.get(`videos/${id}`))!.arrayBuffer());
    expect(stored.length).toBe(bytes.length);
    expect(crypto.subtle.timingSafeEqual(stored, bytes)).toBe(true);
    expect((await detail(ana)).posts).toEqual([expect.objectContaining({ id, filename: "v.mp4", status: "queued", caption: "", hasFile: true })]);
    expect((await detail(bea)).posts).toEqual([]);
  });

  test("accepts iPhone names and keeps their type", async () => {
    const { id, response } = await upload(ana, mp4(100), "IMG_0001.MOV");
    expect(response.status).toBe(200);
    expect((await open(`/api/posts/${id}/video`)).headers.get("Content-Type")).toBe("video/quicktime");
  });

  test("a file that is not a video is refused and leaves nothing behind", async () => {
    const { response } = await upload(ana, new TextEncoder().encode("esto es un texto, no un video"));
    expect(response.status).toBe(400);
    expect((await json(response)).error).toMatch(/video/i);
    expect((await detail(ana)).posts).toEqual([]);
    expect((await env.VIDEOS.list()).objects).toEqual([]);
  });

  test.each([
    ["demasiado grande", { filename: "v.mp4", size: MAX_VIDEO_BYTES + 1 }, 413],
    ["vacío", { filename: "v.mp4", size: 0 }, 400],
    ["otro formato", { filename: "v.avi", size: 100 }, 400],
  ])("refuses before uploading: %s", async (_name, body, status) => {
    const response = await open(`/api/accounts/${ana}/posts`, send("POST", body));
    expect(response.status).toBe(status);
  });

  test("an incomplete upload does not enter the queue", async () => {
    const { id } = await json(open(`/api/accounts/${ana}/posts`, send("POST", { filename: "v.mp4", size: 100 })));
    const part = await json(open(`/api/posts/${id}/parts/1`, { method: "PUT", body: mp4(60) }));
    expect((await open(`/api/posts/${id}/complete`, send("POST", { parts: [part] }))).status).toBe(400);
    expect((await detail(ana)).posts.filter((p: any) => p.status === "queued")).toEqual([]);
  });

  test("finishing twice, after a lost answer, is harmless", async () => {
    const { id } = await json(open(`/api/accounts/${ana}/posts`, send("POST", { filename: "v.mp4", size: 100 })));
    const parts = [await json(open(`/api/posts/${id}/parts/1`, { method: "PUT", body: mp4(100) }))];
    expect((await open(`/api/posts/${id}/complete`, send("POST", { parts }))).status).toBe(200);
    expect((await open(`/api/posts/${id}/complete`, send("POST", { parts }))).status).toBe(200);
    expect((await detail(ana)).posts).toHaveLength(1);
  });

  test("a video cannot be added to an account that does not exist", async () => {
    expect((await open("/api/accounts/nadie/posts", send("POST", { filename: "v.mp4", size: 1 }))).status).toBe(404);
  });
});

describe("cola", () => {
  const schedule = { days: [0, 1, 2, 3, 4, 5, 6], times: ["12:00"], timezone: "UTC" };

  test("shows when each video will go out; without text it has no turn", async () => {
    await open(`/api/accounts/${ana}`, send("PATCH", { schedule }));
    const [first, bare, second, dated] = [await upload(ana), await upload(ana), await upload(ana), await upload(ana)].map((u) => u.id);
    for (const id of [first, second, dated]) await open(`/api/posts/${id}`, send("PATCH", { caption: "hola" }));
    await open(`/api/posts/${dated}`, send("PATCH", { scheduledAt: FUTURE }));
    const noon = (days: number) => { const d = new Date(); d.setUTCHours(12, 0, 0, 0); return d.getTime() + (days + (d.getTime() <= Date.now() ? 1 : 0)) * 86_400_000; };
    expect((await find(ana, first!)).expectedAt).toBe(noon(0));
    expect((await find(ana, second!)).expectedAt).toBe(noon(1));
    expect((await find(ana, bare!)).expectedAt).toBeNull();
    expect((await find(ana, dated!)).expectedAt).toBe(FUTURE);
    await open(`/api/accounts/${ana}`, send("PATCH", { paused: true }));
    expect((await find(ana, first!)).expectedAt).toBeNull();
  });

  test("lists the turns of the coming week, and none while paused", async () => {
    await open(`/api/accounts/${ana}`, send("PATCH", { schedule }));
    const { slots } = await detail(ana);
    expect(slots).toHaveLength(7);
    expect(slots[0]).toBeGreaterThan(Date.now());
    expect(slots[6] - slots[0]).toBe(6 * 86_400_000);
    await open(`/api/accounts/${ana}`, send("PATCH", { paused: true }));
    expect((await detail(ana)).slots).toEqual([]);
    expect((await detail(bea)).slots).toEqual([]);
  });

  test("reordering changes the order and ignores videos from another account", async () => {
    const [a, b, c] = [(await upload(ana)).id, (await upload(ana)).id, (await upload(ana)).id];
    const other = (await upload(bea)).id;
    const before = await env.DB.prepare("SELECT position FROM posts WHERE id = ?").bind(other).first("position");
    await open(`/api/accounts/${ana}/order`, send("PUT", { ids: [c, other, a, b] }));
    expect((await detail(ana)).posts.map((p: any) => p.id)).toEqual([c, a, b]);
    expect(await env.DB.prepare("SELECT position FROM posts WHERE id = ?").bind(other).first("position")).toBe(before);
  });

  test("captions up to 2200 characters", async () => {
    const { id } = await upload(ana);
    expect((await open(`/api/posts/${id}`, send("PATCH", { caption: "x".repeat(2200) }))).status).toBe(200);
    expect((await open(`/api/posts/${id}`, send("PATCH", { caption: "x".repeat(2201) }))).status).toBe(400);
    expect((await find(ana, id)).caption).toHaveLength(2200);
  });

  test("a date in the past is refused; removing the date returns it to the queue", async () => {
    const { id } = await upload(ana);
    expect((await open(`/api/posts/${id}`, send("PATCH", { scheduledAt: Date.now() - 120_000 }))).status).toBe(400);
    expect((await open(`/api/posts/${id}`, send("PATCH", { scheduledAt: "mañana" }))).status).toBe(400);
    await open(`/api/posts/${id}`, send("PATCH", { scheduledAt: FUTURE }));
    expect((await find(ana, id)).scheduledAt).toBe(FUTURE);
    await open(`/api/posts/${id}`, send("PATCH", { scheduledAt: null }));
    expect((await find(ana, id)).scheduledAt).toBeNull();
  });

  test("a failed video returns to the queue with a new date", async () => {
    const { id } = await upload(ana);
    await env.DB.prepare("UPDATE posts SET status = 'failed', error = 'x' WHERE id = ?").bind(id).run();
    await open(`/api/posts/${id}`, send("PATCH", { scheduledAt: FUTURE }));
    expect(await find(ana, id)).toMatchObject({ status: "queued", error: null, scheduledAt: FUTURE });
  });

  test("a video that may already be on Instagram must be retried before editing it", async () => {
    const { id } = await upload(ana);
    await env.DB.prepare("UPDATE posts SET status = 'failed', container_id = 'c', publish_attempted_at = 1 WHERE id = ?").bind(id).run();
    expect((await open(`/api/posts/${id}`, send("PATCH", { scheduledAt: FUTURE }))).status).toBe(409);
    expect((await open(`/api/posts/${id}`, send("PATCH", { caption: "otro" }))).status).toBe(409);
  });

  test.each(["processing", "published"])("a video in state %s cannot be edited", async (status) => {
    const { id } = await upload(ana);
    await env.DB.prepare("UPDATE posts SET status = ? WHERE id = ?").bind(status, id).run();
    expect((await open(`/api/posts/${id}`, send("PATCH", { caption: "tarde" }))).status).toBe(409);
  });

  test("publish now starts at once", async () => {
    const { id } = await upload(ana);
    expect((await open(`/api/posts/${id}/publish`, send("POST"))).status).toBe(200);
    expect((await find(ana, id)).status).toBe("processing");
    expect(fake.containers.size).toBe(1);
  });

  test("publish now says so when it fails at once", async () => {
    const { id } = await upload(ana);
    fake.revoked.add("ana");
    const response = await open(`/api/posts/${id}/publish`, send("POST"));
    expect(response.status).toBe(409);
    expect((await json(response)).error).toMatch(/conecta/i);
    expect((await find(ana, id)).status).toBe("failed");
  });

  test("deleting removes the file; not while it is being published", async () => {
    const { id } = await upload(ana);
    await env.DB.prepare("UPDATE posts SET status = 'processing' WHERE id = ?").bind(id).run();
    expect((await open(`/api/posts/${id}`, send("DELETE"))).status).toBe(409);
    await env.DB.prepare("UPDATE posts SET status = 'queued' WHERE id = ?").bind(id).run();
    expect((await open(`/api/posts/${id}`, send("DELETE"))).status).toBe(200);
    expect(await env.VIDEOS.head(`videos/${id}`)).toBeNull();
    expect((await detail(ana)).posts).toEqual([]);
  });

  test("a video that does not exist answers 404 everywhere", async () => {
    for (const [path, init] of [
      ["", send("PATCH", { caption: "x" })], ["", send("DELETE")], ["/publish", send("POST")],
      ["/complete", send("POST", { parts: [] })], ["/parts/1", { method: "PUT", body: mp4(10) }], ["/video", {}],
    ] as const) {
      expect((await open(`/api/posts/nada${path}`, init)).status).toBe(404);
    }
  });
});
