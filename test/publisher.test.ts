import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { mediaUrl } from "../src/worker/media";
import { startNow, tick } from "../src/worker/publisher";
import { FakeInstagram } from "./fake-instagram";
import { call, env, freshDatabase, link, session } from "./helpers";

const MINUTE = 60_000;
const DAY = 86_400_000;
/** Lunes 2027-01-11, 12:00 en Madrid. */
const NOON = Date.parse("2027-01-11T11:00:00Z");
const DAILY = JSON.stringify({ days: [0, 1, 2, 3, 4, 5, 6], times: ["12:00"], timezone: "Europe/Madrid" });

let fake: FakeInstagram;
let ana: string;
let bea: string;

beforeEach(async () => {
  await freshDatabase();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  fake = new FakeInstagram().install();
  const open = await session();
  ana = await link(open, "ana");
  bea = await link(open, "bea");
  await env.DB.prepare("UPDATE accounts SET last_slot_at = ?, token_refreshed_at = ?").bind(NOON - DAY / 2, NOON).run();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

let order = 0;
async function addPost(account: string, id: string, fields: Record<string, string | number | null> = {}) {
  const row: Record<string, string | number | null> = {
    id, account_id: account, filename: `${id}.mp4`, size: 10, caption: `texto ${id}`,
    status: "queued", position: ++order, has_file: 1, created_at: NOON - DAY, ...fields,
  };
  await env.DB.prepare(`INSERT INTO posts (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => "?")})`)
    .bind(...Object.values(row)).run();
  await env.VIDEOS.put(`videos/${id}`, `video ${id}`);
}
const setAccount = (id: string, sql: string, ...values: unknown[]) =>
  env.DB.prepare(`UPDATE accounts SET ${sql} WHERE id = ?`).bind(...values, id).run();
const post = async (id: string) => (await env.DB.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first<any>())!;
const captions = () => fake.published.map((item) => `${item.owner}: ${item.caption}`);
/** Pasan varios minutos, con una pasada del reloj en cada uno. */
async function minutes(count: number, from: number) {
  for (let i = 0; i < count; i++) await tick(env, from + i * MINUTE);
}

describe("horario", () => {
  test("publishes only the first video of the account whose hour it is", async () => {
    await setAccount(ana, "schedule = ?", DAILY);
    await addPost(ana, "a1");
    await addPost(ana, "a2");
    await addPost(bea, "b1");
    await minutes(5, NOON);
    expect(captions()).toEqual(["ana: texto a1"]);
    expect(await post("a1")).toMatchObject({ status: "published", permalink: expect.stringContaining("/reel/") });
    expect((await post("a2")).status).toBe("queued");
    expect((await post("b1")).status).toBe("queued");
  });

  test("does nothing before the hour", async () => {
    await setAccount(ana, "schedule = ?", DAILY);
    await addPost(ana, "a1");
    await minutes(3, NOON - 5 * MINUTE);
    expect((await post("a1")).status).toBe("queued");
  });

  test("Instagram can download exactly the right video", async () => {
    await setAccount(ana, "schedule = ?", DAILY);
    await addPost(ana, "a1");
    vi.setSystemTime(NOON);
    await minutes(3, NOON);
    const url = new URL(fake.published[0]!.videoUrl);
    const response = await call(url.pathname);
    expect(await response.text()).toBe("video a1");
    expect(response.headers.get("Content-Type")).toBe("video/mp4");
    vi.useRealTimers();
  });

  test("skips a video without text and takes the next one, unless it is meant to have none", async () => {
    await setAccount(ana, "schedule = ?", DAILY);
    await addPost(ana, "sin-texto", { caption: "" });
    await addPost(ana, "a-proposito", { caption: "", no_caption: 1 });
    await minutes(3, NOON);
    expect((await post("sin-texto")).status).toBe("queued");
    expect((await post("a-proposito")).status).toBe("published");
  });

  test("a video still uploading is not taken", async () => {
    await setAccount(ana, "schedule = ?", DAILY);
    await addPost(ana, "subiendo", { status: "uploading", has_file: 0 });
    await minutes(3, NOON);
    expect(fake.published).toEqual([]);
  });

  test.each([
    ["en pausa", "paused = 1"],
    ["desconectada", "status = 'disconnected'"],
  ])("an account %s skips its hour and keeps its videos", async (_name, sql) => {
    await setAccount(ana, `schedule = ?, ${sql}`, DAILY);
    await addPost(ana, "a1");
    await minutes(3, NOON);
    expect((await post("a1")).status).toBe("queued");
  });

  test("an hour missed by more than 60 minutes is skipped", async () => {
    await setAccount(ana, "schedule = ?", DAILY);
    await addPost(ana, "a1");
    await minutes(3, NOON + 61 * MINUTE);
    expect((await post("a1")).status).toBe("queued");
    await minutes(3, NOON + DAY);
    expect((await post("a1")).status).toBe("published");
  });
});

describe("fecha propia", () => {
  test("goes out at its date and leaves the timetable turn for the queue", async () => {
    await setAccount(ana, "schedule = ?", DAILY);
    await addPost(ana, "con-fecha", { scheduled_at: NOON });
    await addPost(ana, "de-cola");
    await minutes(4, NOON);
    expect(captions().sort()).toEqual(["ana: texto con-fecha", "ana: texto de-cola"]);
  });

  test("is not taken early by the timetable", async () => {
    await setAccount(ana, "schedule = ?", DAILY);
    await addPost(ana, "con-fecha", { scheduled_at: NOON + DAY / 2 });
    await minutes(4, NOON);
    expect((await post("con-fecha")).status).toBe("queued");
  });

  test("more than 60 minutes late, it fails with an explanation instead of going out", async () => {
    await addPost(ana, "tarde", { scheduled_at: NOON - 61 * MINUTE });
    await tick(env, NOON);
    expect(await post("tarde")).toMatchObject({ status: "failed", error: expect.stringMatching(/hora/i) });
    expect(fake.containers.size).toBe(0);
  });

  test("waits while the account is paused and goes out if resumed in time", async () => {
    await setAccount(ana, "paused = 1");
    await addPost(ana, "p", { scheduled_at: NOON });
    await minutes(2, NOON);
    expect((await post("p")).status).toBe("queued");
    await setAccount(ana, "paused = 0");
    await minutes(3, NOON + 10 * MINUTE);
    expect((await post("p")).status).toBe("published");
  });

  test("fails with an explanation if the account is disconnected", async () => {
    await setAccount(ana, "status = 'disconnected'");
    await addPost(ana, "p", { scheduled_at: NOON });
    await tick(env, NOON);
    expect(await post("p")).toMatchObject({ status: "failed", error: expect.stringMatching(/conecta/i) });
  });
});

describe("una sola vez", () => {
  test("overlapping runs publish once", async () => {
    await setAccount(ana, "schedule = ?", DAILY);
    await addPost(ana, "a1");
    await addPost(ana, "a2");
    for (let i = 0; i < 5; i++) {
      await Promise.all([1, 2, 3].map(() => tick(env, NOON + i * MINUTE)));
    }
    expect(captions()).toEqual(["ana: texto a1"]);
    expect(fake.containers.size).toBe(1);
  });

  test("an unanswered publish that did work is not repeated", async () => {
    await addPost(ana, "a1", { scheduled_at: NOON });
    let lost = true;
    fake.after = (request) => {
      if (request.path.endsWith("/media_publish") && lost) { lost = false; throw new TypeError("network"); }
    };
    await minutes(10, NOON);
    expect(fake.published).toHaveLength(1);
    expect(await post("a1")).toMatchObject({ status: "published", error: null });
  });

  test("an unanswered publish that did not work is tried again", async () => {
    await addPost(ana, "a1", { scheduled_at: NOON });
    let lost = true;
    fake.before = (request) => {
      if (request.path.endsWith("/media_publish") && lost) { lost = false; throw new TypeError("network"); }
    };
    await minutes(10, NOON);
    expect(fake.published).toHaveLength(1);
    expect((await post("a1")).status).toBe("published");
  });

  test("retrying by hand after losing every answer does not publish again", async () => {
    await addPost(ana, "a1", { scheduled_at: NOON });
    fake.before = (request) => {
      if (fake.published.length) return new Response("", { status: 500 });
      return undefined;
    };
    fake.after = (request) => (request.path.endsWith("/media_publish") ? new Response("", { status: 500 }) : undefined);
    await minutes(30, NOON);
    expect((await post("a1")).status).toBe("failed");
    fake.before = fake.after = () => undefined;
    await startNow(env, "a1", NOON + DAY / 24);
    expect((await post("a1")).status).toBe("published");
    expect(fake.published).toHaveLength(1);
  });

  test("two presses of «publicar ahora» publish once", async () => {
    await addPost(ana, "a1");
    const results = await Promise.allSettled([startNow(env, "a1", NOON), startNow(env, "a1", NOON)]);
    await minutes(4, NOON + MINUTE);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(fake.published).toHaveLength(1);
  });
});

describe("fallos", () => {
  test("waits while Instagram is still processing", async () => {
    fake.initialStatus = "IN_PROGRESS";
    await addPost(ana, "a1", { scheduled_at: NOON });
    await minutes(5, NOON);
    expect((await post("a1")).status).toBe("processing");
    for (const container of fake.containers.values()) container.status = "FINISHED";
    await minutes(2, NOON + 5 * MINUTE);
    expect((await post("a1")).status).toBe("published");
  });

  test("gives up with an explanation if processing never ends", async () => {
    fake.initialStatus = "IN_PROGRESS";
    await addPost(ana, "a1", { scheduled_at: NOON });
    await minutes(2, NOON);
    await tick(env, NOON + 46 * MINUTE);
    expect(await post("a1")).toMatchObject({ status: "failed", error: expect.any(String) });
  });

  test("a video Instagram cannot use fails, and retrying starts from scratch", async () => {
    fake.initialStatus = "ERROR";
    await addPost(ana, "a1", { scheduled_at: NOON });
    await minutes(3, NOON);
    expect(await post("a1")).toMatchObject({ status: "failed", error: expect.any(String) });
    fake.initialStatus = "FINISHED";
    await startNow(env, "a1", NOON + 10 * MINUTE);
    await minutes(3, NOON + 11 * MINUTE);
    expect(await post("a1")).toMatchObject({ status: "published", error: null });
  });

  test("an account that loses its permission is marked, and the others keep publishing", async () => {
    fake.revoked.add("ana");
    await addPost(ana, "a1", { scheduled_at: NOON });
    await addPost(bea, "b1", { scheduled_at: NOON });
    await minutes(4, NOON);
    expect(await post("a1")).toMatchObject({ status: "failed", error: expect.stringMatching(/conecta/i) });
    expect(await env.DB.prepare("SELECT status FROM accounts WHERE id = ?").bind(ana).first("status")).toBe("disconnected");
    expect((await post("b1")).status).toBe("published");
  });

  test("a changed APP_SECRET asks to reconnect instead of breaking everything", async () => {
    await setAccount(ana, "token = ?", "AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    await addPost(ana, "a1", { scheduled_at: NOON });
    await tick(env, NOON);
    expect((await post("a1")).status).toBe("failed");
    expect(await env.DB.prepare("SELECT status FROM accounts WHERE id = ?").bind(ana).first("status")).toBe("disconnected");
  });

  test("the daily limit is explained and can be retried the next day", async () => {
    fake.before = (request) =>
      request.path.endsWith("/media_publish") ? FakeInstagram.error(9, 403, { error_subcode: 2207042 }) : undefined;
    await addPost(ana, "a1", { scheduled_at: NOON });
    await minutes(3, NOON);
    expect(await post("a1")).toMatchObject({ status: "failed", error: expect.stringMatching(/24 horas/) });
    fake.before = () => undefined;
    await startNow(env, "a1", NOON + DAY);
    await minutes(3, NOON + DAY + MINUTE);
    expect((await post("a1")).status).toBe("published");
  });

  test("cannot publish from a disconnected account or without the file", async () => {
    await setAccount(ana, "status = 'disconnected'");
    await addPost(ana, "a1");
    await addPost(bea, "b1", { has_file: 0, status: "failed" });
    await expect(startNow(env, "a1", NOON)).rejects.toThrow(/conecta/i);
    await expect(startNow(env, "b1", NOON)).rejects.toThrow(/archivo/i);
    await expect(startNow(env, "nada", NOON)).rejects.toThrow();
  });
});

describe("aguante", () => {
  test("videos stuck at Instagram do not hold back the rest", async () => {
    fake.initialStatus = "IN_PROGRESS";
    for (let i = 0; i < 5; i++) await addPost(ana, `atascado-${i}`, { scheduled_at: NOON - MINUTE });
    await minutes(2, NOON);
    fake.initialStatus = "FINISHED";
    await addPost(bea, "b1", { scheduled_at: NOON + 2 * MINUTE });
    await minutes(5, NOON + 2 * MINUTE);
    expect((await post("b1")).status).toBe("published");
  });

  test("a cut while taking a turn does not lose the turn", async () => {
    await setAccount(ana, "schedule = ?", DAILY);
    await addPost(ana, "a1");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    // La base de datos deja de responder al ir a sacar el video.
    await env.DB.prepare(
      "CREATE TRIGGER corte BEFORE UPDATE OF status ON posts BEGIN SELECT RAISE(ABORT, 'corte'); END",
    ).run();
    await tick(env, NOON);
    await env.DB.prepare("DROP TRIGGER corte").run();
    await minutes(3, NOON + MINUTE);
    expect((await post("a1")).status).toBe("published");
  });
});

describe("mantenimiento", () => {
  const account = (id: string) => env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(id).first<any>();

  test("renews permissions older than 7 days", async () => {
    const before = await account(ana);
    await tick(env, NOON + 6 * DAY);
    expect((await account(ana)).token).toBe(before.token);
    await minutes(3, NOON + 8 * DAY);
    const after = await account(ana);
    expect(after.token).not.toBe(before.token);
    expect(after.token_refreshed_at).toBeGreaterThan(NOON + 7 * DAY);
    expect(after.status).toBe("connected");
  });

  test("a permission that cannot be renewed marks the account; a passing failure does not", async () => {
    fake.before = () => new Response("", { status: 500 });
    await minutes(3, NOON + 8 * DAY);
    expect((await account(ana)).status).toBe("connected");
    fake.before = () => undefined;
    fake.revoked.add("ana");
    await minutes(3, NOON + 9 * DAY);
    expect((await account(ana)).status).toBe("disconnected");
    expect((await account(bea)).status).toBe("connected");
  });

  test("deletes the file three days after publishing and keeps the record", async () => {
    await addPost(ana, "a1", { status: "published", published_at: NOON });
    await tick(env, NOON + 3 * DAY - MINUTE);
    expect(await env.VIDEOS.head("videos/a1")).not.toBeNull();
    await tick(env, NOON + 3 * DAY + MINUTE);
    expect(await env.VIDEOS.head("videos/a1")).toBeNull();
    expect(await post("a1")).toMatchObject({ status: "published", has_file: 0 });
  });

  test("forgets uploads abandoned for a day", async () => {
    await addPost(ana, "a1", { status: "uploading", has_file: 0, created_at: NOON });
    await tick(env, NOON + DAY - MINUTE);
    expect(await post("a1")).not.toBeNull();
    await tick(env, NOON + DAY + MINUTE);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM posts").first("n")).toBe(0);
  });
});

describe("dirección del video", () => {
  test("only opens with a valid signature, for that video and for a limited time", async () => {
    await addPost(ana, "a1");
    await addPost(ana, "a2");
    const { pathname } = new URL(await mediaUrl(env, "a1", Date.now()));
    expect((await call(pathname)).status).toBe(200);
    expect((await call(pathname.replace("a1.mp4", "a2.mp4"))).status).toBe(403);
    expect((await call("/media/99999999999999/firma/a1.mp4")).status).toBe(403);
    const old = new URL(await mediaUrl(env, "a1", Date.now() - DAY)).pathname;
    expect((await call(old)).status).toBe(403);
  });

  test("serves parts of the file, as video players need", async () => {
    await addPost(ana, "a1");
    const { pathname } = new URL(await mediaUrl(env, "a1", Date.now()));
    const range = async (value: string) => {
      const response = await call(pathname, { headers: { Range: value } });
      return [response.status, await response.text(), response.headers.get("Content-Range")];
    };
    expect(await range("bytes=0-4")).toEqual([206, "video", "bytes 0-4/8"]);
    expect(await range("bytes=6-")).toEqual([206, "a1", "bytes 6-7/8"]);
    expect(await range("bytes=-2")).toEqual([206, "a1", "bytes 6-7/8"]);
    expect((await range("bytes=50-"))[0]).toBe(416);
    const head = await call(pathname, { method: "HEAD" });
    expect([head.status, head.headers.get("Content-Length")]).toEqual([200, "8"]);
  });
});
