import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FakeInstagram, IDS } from "./fake-instagram";
import { env, freshDatabase, json, link, notice, ORIGIN, send, session } from "./helpers";

let open: Awaited<ReturnType<typeof session>>;
let fake: FakeInstagram;
beforeEach(async () => {
  await freshDatabase();
  open = await session();
  fake = new FakeInstagram().install();
});
afterEach(() => vi.unstubAllGlobals());

const accounts = async () => (await json(open("/api/state"))).accounts;
const TIMES = { days: [1, 2], times: ["12:00"], timezone: "Europe/Madrid" };

describe("conectar", () => {
  test("shows the exact address to register in Meta", async () => {
    expect((await json(open("/api/state"))).redirectUri).toBe(`${ORIGIN}/api/instagram/callback`);
  });

  test("links an account and stores its permission encrypted", async () => {
    const id = await link(open, "ana");
    expect(await accounts()).toEqual([
      expect.objectContaining({ id, username: "ana", status: "connected", paused: false, schedule: null, queued: 0 }),
    ]);
    const row = await env.DB.prepare("SELECT * FROM accounts").first<Record<string, string>>();
    expect(row!.ig_id).toBe(IDS.ana);
    expect(JSON.stringify(row)).not.toContain("long-ana");
  });

  test("linking again renews the same account instead of adding another", async () => {
    const id = await link(open, "ana");
    await env.DB.prepare("UPDATE accounts SET status = 'disconnected'").run();
    expect(await link(open, "ana")).toBe(id);
    expect(await accounts()).toEqual([expect.objectContaining({ id, status: "connected" })]);
  });

  test("ignores a return that this browser did not start", async () => {
    const response = await open("/api/instagram/callback?code=code-ana&state=inventado");
    expect(response.status).toBe(302);
    expect(notice(response)).toMatchObject({ kind: "error" });
    expect(await accounts()).toEqual([]);
  });

  test("cancelling on Instagram returns to the panel with an explanation", async () => {
    const start = await open("/api/instagram/connect");
    const state = new URL(start.headers.get("Location")!).searchParams.get("state");
    const response = await open(`/api/instagram/callback?error=access_denied&state=${state}`, {
      headers: { Cookie: start.headers.get("Set-Cookie")!.split(";")[0]! },
    });
    expect(response.headers.get("Location")).toBe("/");
    expect(notice(response)!.text).toMatch(/cancel/i);
  });

  test("a failure on Instagram's side also returns to the panel", async () => {
    fake.before = () => new Response("", { status: 500 });
    const start = await open("/api/instagram/connect");
    const state = new URL(start.headers.get("Location")!).searchParams.get("state");
    const response = await open(`/api/instagram/callback?code=code-ana&state=${state}`, {
      headers: { Cookie: start.headers.get("Set-Cookie")!.split(";")[0]! },
    });
    expect(response.status).toBe(302);
    expect(notice(response)).toMatchObject({ kind: "error" });
  });
});

describe("ajustes de la cuenta", () => {
  test("each account keeps its own timetable and pause", async () => {
    const ana = await link(open, "ana");
    const bea = await link(open, "bea");
    await open(`/api/accounts/${ana}`, send("PATCH", { schedule: TIMES, paused: true }));
    const state = await accounts();
    expect(state.find((a: any) => a.id === ana)).toMatchObject({ schedule: TIMES, paused: true });
    expect(state.find((a: any) => a.id === bea)).toMatchObject({ schedule: null, paused: false });
  });

  test("a wrong timetable is refused with a message", async () => {
    const ana = await link(open, "ana");
    const response = await open(`/api/accounts/${ana}`, send("PATCH", { schedule: { ...TIMES, times: ["25:00"] } }));
    expect(response.status).toBe(400);
    expect((await json(response)).error).toMatch(/hora/i);
  });

  test("saving a timetable never triggers an hour that already passed", async () => {
    const ana = await link(open, "ana");
    await env.DB.prepare("UPDATE accounts SET last_slot_at = 0").run();
    await open(`/api/accounts/${ana}`, send("PATCH", { schedule: TIMES }));
    expect(await env.DB.prepare("SELECT last_slot_at FROM accounts").first("last_slot_at")).toBeGreaterThan(Date.now() - 5000);
  });

  test("removing an account deletes its videos and leaves the others", async () => {
    const ana = await link(open, "ana");
    const bea = await link(open, "bea");
    const insert = env.DB.prepare(
      "INSERT INTO posts (id, account_id, filename, size, status, position, has_file, created_at) VALUES (?, ?, 'v.mp4', 1, 'queued', 1, 1, 0)",
    );
    await env.DB.batch([insert.bind("p-ana", ana), insert.bind("p-bea", bea)]);
    await env.VIDEOS.put("videos/p-ana", "a");
    await env.VIDEOS.put("videos/p-bea", "b");
    expect((await open(`/api/accounts/${ana}`, send("DELETE"))).status).toBe(200);
    expect((await accounts()).map((a: any) => a.id)).toEqual([bea]);
    expect((await env.VIDEOS.list()).objects.map((o) => o.key)).toEqual(["videos/p-bea"]);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM posts").first("n")).toBe(1);
  });

  test("an account that does not exist answers 404", async () => {
    expect((await open("/api/accounts/nadie")).status).toBe(404);
    expect((await open("/api/accounts/nadie", send("PATCH", { paused: true }))).status).toBe(404);
  });
});
