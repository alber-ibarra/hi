import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { decrypt, encrypt } from "../src/worker/crypto";
import { missingConfig } from "../src/worker/env";
import { call, env, freshDatabase, json, login, session } from "./helpers";

beforeEach(freshDatabase);
afterEach(() => vi.useRealTimers());

describe("acceso", () => {
  test("a wrong password is refused and opens nothing", async () => {
    const response = await login("otra-clave");
    expect(response.status).toBe(401);
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect((await call("/api/state")).status).toBe(401);
  });

  test("the right password opens the panel", async () => {
    const open = await session();
    expect((await open("/api/state")).status).toBe(200);
    expect(await json(open("/api/session"))).toEqual({ authenticated: true, missing: [] });
    expect(await json(call("/api/session"))).toEqual({ authenticated: false, missing: [] });
  });

  test("the session cookie cannot be read by scripts or sent from other sites", async () => {
    const cookie = (await login()).headers.get("Set-Cookie")!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  test("a session with a changed expiry is refused", async () => {
    const [name, value] = (await login()).headers.get("Set-Cookie")!.split(";")[0]!.split("=");
    const [expiry, signature] = value!.split(".");
    const forged = `${name}=${Number(expiry) + 1000}.${signature}`;
    expect((await call("/api/state", { headers: { Cookie: forged } })).status).toBe(401);
  });

  test("a session expires after 30 days", async () => {
    const open = await session();
    vi.useFakeTimers({ now: Date.now() + 31 * 86_400_000, toFake: ["Date"] });
    expect((await open("/api/state")).status).toBe(401);
  });

  test("eight failures from one address block it for 15 minutes, others can enter", async () => {
    const from = (ip: string) => ({ "CF-Connecting-IP": ip });
    for (let i = 0; i < 8; i++) expect((await login("mal", from("1.1.1.1"))).status).toBe(401);
    expect((await login(undefined, from("1.1.1.1"))).status).toBe(429);
    expect((await login(undefined, from("2.2.2.2"))).status).toBe(200);
    vi.useFakeTimers({ now: Date.now() + 16 * 60_000, toFake: ["Date"] });
    expect((await login(undefined, from("1.1.1.1"))).status).toBe(200);
  });

  test("a request sent from another website is refused", async () => {
    const open = await session();
    const response = await open("/api/logout", { method: "POST", headers: { Origin: "https://malo.test" } });
    expect(response.status).toBe(403);
  });

  test("an unknown address inside the panel answers 404 in JSON", async () => {
    const open = await session();
    const response = await open("/api/nada");
    expect(response.status).toBe(404);
    expect(await json(response)).toHaveProperty("error");
  });
});

describe("configuración", () => {
  test("names every secret that is missing or too short", () => {
    expect(missingConfig({ ...env, ADMIN_PASSWORD: "corta", APP_SECRET: "", IG_APP_ID: undefined })).toEqual([
      "ADMIN_PASSWORD",
      "APP_SECRET",
      "IG_APP_ID",
    ]);
  });
});

describe("cifrado", () => {
  test("round-trips, never repeats, and needs the same key", async () => {
    const first = await encrypt("clave-a", "secreto");
    expect(first).not.toContain("secreto");
    expect(await encrypt("clave-a", "secreto")).not.toBe(first);
    expect(await decrypt("clave-a", first)).toBe("secreto");
    await expect(decrypt("clave-b", first)).rejects.toThrow();
  });
});
