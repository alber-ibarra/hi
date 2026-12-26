import { Hono, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { safeEqual, sign } from "./crypto";
import { missingConfig, type Env } from "./env";
import { UserError } from "./errors";

const COOKIE = "__Host-session";
const SESSION_MS = 30 * 86_400_000;
const MAX_FAILURES = 8;
const BLOCK_MS = 15 * 60_000;

type App = { Bindings: Env };

/** La firma incluye la contraseña: al cambiarla se cierran las sesiones. */
const signature = (env: Env, expiry: string) =>
  sign(env.APP_SECRET!, `sesion:${expiry}:${env.ADMIN_PASSWORD}`);

const canLogIn = (env: Env) => {
  const missing = missingConfig(env);
  return !missing.includes("ADMIN_PASSWORD") && !missing.includes("APP_SECRET");
};

async function isAuthenticated(env: Env, cookie: string | undefined): Promise<boolean> {
  if (!cookie || !canLogIn(env)) return false;
  const [expiry = "", given = ""] = cookie.split(".");
  return Number(expiry) > Date.now() && safeEqual(given, await signature(env, expiry));
}

export const requireSession: MiddlewareHandler<App> = async (c, next) => {
  if (!(await isAuthenticated(c.env, getCookie(c, COOKIE)))) {
    throw new UserError("Tu sesión ha caducado. Vuelve a entrar.", 401);
  }
  await next();
};

/** Rechaza cambios pedidos desde otra web. */
export const sameOrigin: MiddlewareHandler<App> = async (c, next) => {
  const reads = c.req.method === "GET" || c.req.method === "HEAD";
  if (!reads && c.req.header("Origin") !== new URL(c.req.url).origin) {
    throw new UserError("Petición no permitida.", 403);
  }
  await next();
};

async function isBlocked(db: D1Database, ip: string, now: number): Promise<boolean> {
  const row = await db
    .prepare("SELECT failures FROM login_attempts WHERE ip = ? AND since > ?")
    .bind(ip, now - BLOCK_MS)
    .first<{ failures: number }>();
  return (row?.failures ?? 0) >= MAX_FAILURES;
}

async function recordFailure(db: D1Database, ip: string, now: number): Promise<void> {
  const old = now - BLOCK_MS;
  await db.batch([
    db.prepare("DELETE FROM login_attempts WHERE since <= ?").bind(old),
    db
      .prepare(
        `INSERT INTO login_attempts (ip, failures, since) VALUES (?, 1, ?)
         ON CONFLICT (ip) DO UPDATE SET failures = failures + 1`,
      )
      .bind(ip, now),
  ]);
}

export const auth = new Hono<App>()
  .get("/session", async (c) =>
    c.json({
      authenticated: await isAuthenticated(c.env, getCookie(c, COOKIE)),
      missing: missingConfig(c.env),
    }),
  )
  .post("/login", async (c) => {
    if (!canLogIn(c.env)) throw new UserError("Falta configurar la contraseña del panel en Cloudflare.", 503);
    const now = Date.now();
    const ip = c.req.header("CF-Connecting-IP") ?? "desconocida";
    if (await isBlocked(c.env.DB, ip, now)) {
      throw new UserError("Demasiados intentos. Espera 15 minutos y vuelve a probar.", 429);
    }
    const body = await c.req.json<{ password?: unknown }>().catch(() => ({ password: undefined }));
    if (!(await safeEqual(String(body.password ?? ""), c.env.ADMIN_PASSWORD!))) {
      await recordFailure(c.env.DB, ip, now);
      throw new UserError("La contraseña no es correcta.", 401);
    }
    await c.env.DB.prepare("DELETE FROM login_attempts WHERE ip = ?").bind(ip).run();
    const expiry = String(now + SESSION_MS);
    setCookie(c, COOKIE, `${expiry}.${await signature(c.env, expiry)}`, {
      path: "/",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      maxAge: SESSION_MS / 1000,
    });
    return c.json({ ok: true });
  })
  .post("/logout", (c) => {
    deleteCookie(c, COOKIE, { path: "/", secure: true });
    return c.json({ ok: true });
  });
