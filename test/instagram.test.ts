import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Instagram, InstagramError } from "../src/worker/instagram";
import { FakeInstagram, IDS } from "./fake-instagram";
import { env } from "./helpers";

let fake: FakeInstagram;
const instagram = new Instagram(env);
beforeEach(() => { fake = new FakeInstagram().install(); });
afterEach(() => vi.unstubAllGlobals());

const failure = (promise: Promise<unknown>) =>
  promise.then(() => { throw new Error("no falló"); }, (error: InstagramError) => error);

describe("Instagram", () => {
  test("the login page asks for publishing permission and for a fresh login", () => {
    const url = new URL(instagram.authorizeUrl("https://panel.test/cb", "abc"));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "app-123",
      redirect_uri: "https://panel.test/cb",
      response_type: "code",
      scope: "instagram_business_basic,instagram_business_content_publish",
      state: "abc",
      force_reauth: "true",
    });
  });

  test("uses Instagram's real addresses unless told otherwise", () => {
    const real = new Instagram({ ...env, IG_BASE_URL: undefined });
    expect(real.authorizeUrl("https://panel.test/cb", "x")).toMatch(/^https:\/\/www\.instagram\.com\/oauth\/authorize\?/);
  });

  test("a code becomes a 60-day permission", async () => {
    const { token, expiresAt } = await instagram.exchangeCode("code-ana", "https://panel.test/cb");
    expect(token).toMatch(/^long-ana/);
    expect(expiresAt - Date.now()).toBeGreaterThan(59 * 86_400_000);
  });

  test("refuses the link when publishing permission was unticked", async () => {
    fake.permissions = "instagram_business_basic";
    const error = await failure(instagram.exchangeCode("code-ana", "https://panel.test/cb"));
    expect(error.message).toMatch(/permiso/i);
  });

  test("keeps the account id exact", async () => {
    expect((await instagram.profile("long-ana-1")).id).toBe(IDS.ana);
  });

  test("a reel is requested with its video and caption", async () => {
    await instagram.createReel(IDS.ana!, "long-ana-1", { videoUrl: "https://v.test/a.mp4", caption: "Hola 👋 #uno & dos" });
    expect(fake.calls.at(-1)!.params).toMatchObject({
      media_type: "REELS",
      video_url: "https://v.test/a.mp4",
      caption: "Hola 👋 #uno & dos",
    });
  });

  test.each([
    ["permiso retirado", () => FakeInstagram.error(190, 401), "auth"],
    ["tope diario", () => FakeInstagram.error(9, 403, { error_subcode: 2207042 }), "limit"],
    ["formato no admitido", () => FakeInstagram.error(352, 400, { error_subcode: 2207026 }), "rejected"],
    ["demasiadas consultas", () => FakeInstagram.error(4, 400), "transient"],
    ["marcado como temporal", () => FakeInstagram.error(-1, 400, { is_transient: true }), "transient"],
    ["caída con página HTML", () => new Response("<html>", { status: 502 }), "transient"],
    ["sin conexión", () => { throw new TypeError("network"); }, "transient"],
  ])("classifies: %s", async (_name, before, kind) => {
    fake.before = before;
    const error = await failure(instagram.publish(IDS.ana!, "long-ana-1", "c"));
    expect(error).toBeInstanceOf(InstagramError);
    expect(error.kind).toBe(kind);
    expect(error.message).not.toMatch(/undefined|TypeError/);
  });

  test("passes on Instagram's own explanation when it rejects a video", async () => {
    fake.before = () => FakeInstagram.error(352, 400, { error_user_msg: "El video es demasiado corto" });
    expect((await failure(instagram.publish("1", "long-ana-1", "c"))).message).toContain("El video es demasiado corto");
  });
});
