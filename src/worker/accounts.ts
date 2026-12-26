import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Account, PanelState, Schedule } from "../shared/types";
import { encrypt } from "./crypto";
import { setSetting } from "./db";
import { missingConfig, type Env } from "./env";
import { UserError } from "./errors";
import { deleteFiles } from "./files";
import { Instagram, InstagramError, type Permission, type Profile } from "./instagram";
import { nextSlots, parseSchedule } from "./schedule";

const STATE_COOKIE = "__Host-ig-state";
export const PUBLIC_ORIGIN = "public_origin";

export interface AccountRow {
  id: string;
  ig_id: string;
  username: string;
  name: string | null;
  picture: string | null;
  status: "connected" | "disconnected";
  paused: number;
  token: string;
  token_expires_at: number;
  token_refreshed_at: number;
  schedule: string | null;
  last_slot_at: number;
}

interface AccountCounts {
  queued: number;
  failed: number;
  ready: number;
  next_dated: number | null;
}

export const scheduleOf = (row: Pick<AccountRow, "schedule">): Schedule | null =>
  row.schedule ? JSON.parse(row.schedule) : null;

const SUMMARY = `
  SELECT a.*,
    count(CASE WHEN p.status = 'queued' THEN 1 END) AS queued,
    count(CASE WHEN p.status = 'failed' THEN 1 END) AS failed,
    count(CASE WHEN p.status = 'queued' AND p.scheduled_at IS NULL AND (p.caption <> '' OR p.no_caption) THEN 1 END) AS ready,
    min(CASE WHEN p.status = 'queued' THEN p.scheduled_at END) AS next_dated
  FROM accounts a LEFT JOIN posts p ON p.account_id = a.id`;

function toAccount(row: AccountRow & AccountCounts, now: number): Account {
  const schedule = scheduleOf(row);
  const running = row.status === "connected" && !row.paused;
  const slot = running && schedule && row.ready ? nextSlots(schedule, now, 1)[0] : undefined;
  const next = [slot, running ? row.next_dated : null].filter((time) => typeof time === "number");
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    picture: row.picture,
    status: row.status,
    paused: Boolean(row.paused),
    schedule,
    queued: row.queued,
    failed: row.failed,
    nextAt: next.length ? Math.min(...next) : null,
  };
}

export async function listAccounts(db: D1Database, now: number): Promise<Account[]> {
  const { results } = await db
    .prepare(`${SUMMARY} GROUP BY a.id ORDER BY a.created_at, a.id`)
    .all<AccountRow & AccountCounts>();
  return results.map((row) => toAccount(row, now));
}

export async function getAccount(db: D1Database, id: string, now: number): Promise<Account> {
  const row = await db.prepare(`${SUMMARY} WHERE a.id = ? GROUP BY a.id`).bind(id).first<AccountRow & AccountCounts>();
  if (!row) throw new UserError("Esa cuenta ya no está en el panel.", 404);
  return toAccount(row, now);
}

async function saveAccount(env: Env, profile: Profile, permission: Permission, now: number): Promise<string> {
  const id = await env.DB.prepare(
    `INSERT INTO accounts (id, ig_id, username, name, picture, token, token_expires_at, token_refreshed_at, last_slot_at, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?8)
     ON CONFLICT (ig_id) DO UPDATE SET
       username = excluded.username, name = excluded.name, picture = excluded.picture,
       token = excluded.token, token_expires_at = excluded.token_expires_at,
       token_refreshed_at = excluded.token_refreshed_at,
       last_slot_at = excluded.last_slot_at, status = 'connected'
     RETURNING id`,
  )
    .bind(
      crypto.randomUUID(),
      profile.id,
      profile.username,
      profile.name,
      profile.picture,
      await encrypt(env.APP_SECRET!, permission.token),
      permission.expiresAt,
      now,
    )
    .first<string>("id");
  return id!;
}

type App = { Bindings: Env };

const redirectUri = (c: Context<App>) => `${new URL(c.req.url).origin}/api/instagram/callback`;

/** Vuelve al panel enseñando un aviso; la web lo lee una vez y lo borra. */
export function backToPanel(c: Context, kind: "ok" | "error", text: string, account = ""): Response {
  setCookie(c, "aviso", JSON.stringify({ kind, text: text.slice(0, 500) }), {
    path: "/",
    secure: true,
    sameSite: "Lax",
    maxAge: 60,
  });
  return c.redirect(account ? `/#${account}` : "/");
}

export const accounts = new Hono<App>()
  .get("/state", async (c) => {
    const state: PanelState = {
      accounts: await listAccounts(c.env.DB, Date.now()),
      redirectUri: redirectUri(c),
      missing: missingConfig(c.env),
    };
    return c.json(state);
  })
  .get("/instagram/connect", (c) => {
    if (missingConfig(c.env).length) throw new UserError("Antes hay que configurar la app de Meta.", 503);
    const state = crypto.randomUUID();
    setCookie(c, STATE_COOKIE, state, { path: "/", httpOnly: true, secure: true, sameSite: "Lax", maxAge: 600 });
    return c.redirect(new Instagram(c.env).authorizeUrl(redirectUri(c), state));
  })
  .get("/instagram/callback", async (c) => {
    const { code, state, error } = c.req.query();
    const expected = getCookie(c, STATE_COOKIE);
    deleteCookie(c, STATE_COOKIE, { path: "/", secure: true });
    if (!state || state !== expected) {
      throw new UserError("La conexión ha caducado. Pulsa otra vez «Conectar Instagram».");
    }
    if (error || !code) throw new UserError("Has cancelado la conexión con Instagram.");
    const instagram = new Instagram(c.env);
    const permission = await instagram.exchangeCode(code, redirectUri(c));
    const profile = await instagram.profile(permission.token);
    const id = await saveAccount(c.env, profile, permission, Date.now());
    await setSetting(c.env.DB, PUBLIC_ORIGIN, new URL(c.req.url).origin);
    return backToPanel(c, "ok", `@${profile.username} está conectada.`, id);
  })
  .patch("/accounts/:id", async (c) => {
    const id = c.req.param("id");
    const body = await c.req.json<{ paused?: unknown; schedule?: unknown }>();
    const now = Date.now();
    await getAccount(c.env.DB, id, now);
    // `last_slot_at` se adelanta para que ningún cambio dispare una hora pasada.
    if (body.schedule !== undefined) {
      await c.env.DB.prepare("UPDATE accounts SET schedule = ?, last_slot_at = ? WHERE id = ?")
        .bind(JSON.stringify(parseSchedule(body.schedule)), now, id)
        .run();
    }
    if (typeof body.paused === "boolean") {
      await c.env.DB.prepare("UPDATE accounts SET paused = ?, last_slot_at = ? WHERE id = ?")
        .bind(body.paused ? 1 : 0, now, id)
        .run();
    }
    return c.json(await getAccount(c.env.DB, id, now));
  })
  .delete("/accounts/:id", async (c) => {
    const id = c.req.param("id");
    await getAccount(c.env.DB, id, Date.now());
    const { results } = await c.env.DB.prepare(
      "SELECT id, upload_id FROM posts WHERE account_id = ? AND (has_file OR upload_id IS NOT NULL)",
    )
      .bind(id)
      .all<{ id: string; upload_id: string | null }>();
    await deleteFiles(c.env, results);
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM posts WHERE account_id = ?").bind(id),
      c.env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(id),
    ]);
    return c.json({ ok: true });
  });

export function friendlyMessage(error: unknown): { message: string; status: UserError["status"] } | null {
  if (error instanceof UserError) return { message: error.message, status: error.status };
  if (error instanceof InstagramError) return { message: error.message, status: 502 };
  return null;
}
