import { reset } from "cloudflare:test";
import { env as workerEnv, exports } from "cloudflare:workers";
import { createSchema } from "../src/worker/db";
import type { Env } from "../src/worker/env";

export const env = workerEnv as unknown as Env;
export const ORIGIN = "https://panel.test";
export const PASSWORD = "una-clave-larga-de-prueba";

export async function freshDatabase() {
  await reset();
  await createSchema(env.DB);
}

/** Llama al Worker como lo haría el navegador desde el propio panel. */
export function call(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.method && init.method !== "GET" && !headers.has("Origin")) headers.set("Origin", ORIGIN);
  const worker = (exports as unknown as { default: Fetcher }).default;
  return worker.fetch(new Request(ORIGIN + path, { redirect: "manual", ...init, headers }));
}

export async function login(password = PASSWORD, headers: Record<string, string> = {}) {
  return call("/api/login", { method: "POST", body: JSON.stringify({ password }), headers });
}

/** Inicia sesión y devuelve una función para llamar con esa sesión. */
export async function session() {
  const response = await login();
  const cookie = response.headers.get("Set-Cookie")!.split(";")[0]!;
  return (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("Cookie", [cookie, headers.get("Cookie")].filter(Boolean).join("; "));
    return call(path, { ...init, headers });
  };
}

export const json = async <T = any>(response: Response | Promise<Response>): Promise<T> =>
  (await response).json() as Promise<T>;

type Open = Awaited<ReturnType<typeof session>>;

/** Recorre el inicio de sesión de Instagram y devuelve el id de la cuenta. */
export async function link(open: Open, person: string): Promise<string> {
  const start = await open("/api/instagram/connect");
  const state = new URL(start.headers.get("Location")!).searchParams.get("state")!;
  const cookie = start.headers.get("Set-Cookie")!.split(";")[0]!;
  const back = await open(`/api/instagram/callback?code=code-${person}&state=${state}`, { headers: { Cookie: cookie } });
  return new URL(back.headers.get("Location")!, ORIGIN).hash.slice(1);
}

/** El aviso que verá la persona al volver al panel. */
export function notice(response: Response): { kind: string; text: string } | null {
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith("aviso="));
  return cookie ? JSON.parse(decodeURIComponent(cookie.slice(6).split(";")[0]!)) : null;
}

export const send = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});
