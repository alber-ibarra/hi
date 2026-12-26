import { scheduleOf, type AccountRow } from "./accounts";
import { decrypt, encrypt } from "./crypto";
import type { Env } from "./env";
import { UserError } from "./errors";
import { deleteFiles } from "./files";
import { Instagram, InstagramError } from "./instagram";
import { mediaUrl } from "./media";
import { lastSlot } from "./schedule";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Pasado este retraso, un video ya no sale solo. */
const MAX_DELAY = HOUR;
/** Mientras dura, ninguna otra ejecución toca el mismo video. */
const LOCK = 2 * MINUTE;
/** Espera tras un intento de publicar sin respuesta, antes de repetirlo. */
const CONFIRM = 2 * MINUTE;
const MAX_PROCESSING = 45 * MINUTE;
const MAX_TRIES = 5;
/** Mantiene cada ejecución dentro del plan gratuito (50 consultas). */
const POSTS_PER_RUN = 5;
const REFRESH_EVERY = 7 * DAY;
const KEEP_VIDEO = 3 * DAY;
const KEEP_UPLOAD = DAY;

const RECONNECT = "La cuenta está desconectada. Vuelve a conectarla y pulsa Reintentar.";

interface PostRow {
  id: string;
  account_id: string;
  caption: string;
  container_id: string | null;
  publish_attempted_at: number | null;
  started_at: number;
  tries: number;
}

/** Una pasada del reloj: se ejecuta cada minuto. */
export async function tick(env: Env, now: number): Promise<void> {
  // Un fallo en un paso no debe impedir los demás.
  for (const step of [takeSlots, takeDated, advanceAll, refreshPermission, deleteOldVideos, deleteOldUploads]) {
    try {
      await step(env, now);
    } catch (error) {
      console.error(step.name, error);
    }
  }
}

/** Saca el primer video listo de cada cuenta cuya hora acaba de llegar. */
async function takeSlots(env: Env, now: number): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT * FROM accounts WHERE status = 'connected' AND paused = 0 AND schedule IS NOT NULL",
  ).all<AccountRow>();
  for (const account of results) {
    const slot = lastSlot(scheduleOf(account)!, account.last_slot_at, now);
    if (slot === null) continue;
    const late = now - slot > MAX_DELAY;
    // Las dos cosas ocurren juntas o no ocurren. Exigir el `last_slot_at`
    // leído hace que, de varias ejecuciones a la vez, solo una saque video.
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE posts SET status = 'processing', started_at = ?1, tries = 0
         WHERE status = 'queued' AND ?4 = 0
         AND (SELECT last_slot_at FROM accounts WHERE id = ?2) = ?3
         AND id = (
           SELECT id FROM posts
           WHERE account_id = ?2 AND status = 'queued' AND scheduled_at IS NULL AND (caption <> '' OR no_caption)
           ORDER BY position LIMIT 1)`,
      ).bind(now, account.id, account.last_slot_at, late ? 1 : 0),
      env.DB.prepare("UPDATE accounts SET last_slot_at = ? WHERE id = ? AND last_slot_at = ?").bind(
        slot,
        account.id,
        account.last_slot_at,
      ),
    ]);
  }
}

async function takeDated(env: Env, now: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE posts SET status = 'failed', error = ? WHERE status = 'queued' AND scheduled_at < ?",
    ).bind("Se pasó su hora y no llegó a salir. Publícalo ahora o ponle otra fecha.", now - MAX_DELAY),
    env.DB.prepare(
      `UPDATE posts SET status = 'failed', error = ? WHERE status = 'queued' AND scheduled_at <= ?
       AND account_id IN (SELECT id FROM accounts WHERE status = 'disconnected')`,
    ).bind(RECONNECT, now),
    env.DB.prepare(
      `UPDATE posts SET status = 'processing', started_at = ?1, tries = 0 WHERE status = 'queued' AND scheduled_at <= ?1
       AND account_id IN (SELECT id FROM accounts WHERE status = 'connected' AND paused = 0)`,
    ).bind(now),
  ]);
}

async function advanceAll(env: Env, now: number): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT id FROM posts WHERE status = 'processing' AND locked_until <= ? ORDER BY locked_until, started_at LIMIT ?",
  )
    .bind(now, POSTS_PER_RUN)
    .all<{ id: string }>();
  await Promise.all(results.map(({ id }) => advance(env, id, now)));
}

/** Empieza a publicar ya, tanto un video en cola como uno con error. */
export async function startNow(env: Env, postId: string, now: number): Promise<void> {
  const post = await env.DB.prepare(
    "SELECT p.has_file, a.status FROM posts p JOIN accounts a ON a.id = p.account_id WHERE p.id = ?",
  )
    .bind(postId)
    .first<{ has_file: number; status: string }>();
  if (!post) throw new UserError("Ese video ya no existe.", 404);
  if (post.status !== "connected") throw new UserError(RECONNECT, 409);
  if (!post.has_file) throw new UserError("El archivo de este video ya no está. Súbelo otra vez.", 409);
  const claim = await env.DB.prepare(
    `UPDATE posts SET status = 'processing', started_at = ?, tries = 0, error = NULL, locked_until = 0
     WHERE id = ? AND status IN ('queued', 'failed')`,
  )
    .bind(now, postId)
    .run();
  if (!claim.meta.changes) throw new UserError("Ese video ya se está publicando.", 409);
  await advance(env, postId, now);
}

/** Da el siguiente paso de un video. Nunca lanza: deja el fallo anotado. */
export async function advance(env: Env, postId: string, now: number): Promise<void> {
  const post = await env.DB.prepare(
    "UPDATE posts SET locked_until = ? WHERE id = ? AND status = 'processing' AND locked_until <= ? RETURNING *",
  )
    .bind(now + LOCK, postId, now)
    .first<PostRow>();
  if (!post) return;
  try {
    const account = (await env.DB.prepare("SELECT * FROM accounts WHERE id = ?").bind(post.account_id).first<AccountRow>())!;
    await step(env, post, account, now);
  } catch (error) {
    await handleFailure(env, post, error, now);
  }
}

async function tokenOf(env: Env, account: AccountRow): Promise<string> {
  if (account.status !== "connected") throw new InstagramError("auth", RECONNECT);
  try {
    return await decrypt(env.APP_SECRET!, account.token);
  } catch {
    throw new InstagramError("auth", RECONNECT);
  }
}

async function step(env: Env, post: PostRow, account: AccountRow, now: number): Promise<void> {
  const instagram = new Instagram(env);
  const token = await tokenOf(env, account);

  if (!post.container_id) {
    const videoUrl = await mediaUrl(env, post.id, now);
    const container = await instagram.createReel(account.ig_id, token, { videoUrl, caption: post.caption });
    return update(env, post, { container_id: container, locked_until: now });
  }

  // El estado se consulta siempre antes de publicar: si un intento anterior
  // se quedó sin respuesta, aquí se sabe si llegó a publicarse.
  const { code, detail } = await instagram.containerStatus(post.container_id, token);
  switch (code) {
    case "PUBLISHED":
      return markPublished(env, post, null, now);
    case "FINISHED": {
      if (post.publish_attempted_at && now - post.publish_attempted_at < CONFIRM) break;
      await update(env, post, { publish_attempted_at: now });
      post.publish_attempted_at = now;
      const mediaId = await instagram.publish(account.ig_id, token, post.container_id);
      return markPublished(env, post, await instagram.permalink(mediaId, token).catch(() => null), now);
    }
    case "EXPIRED":
      return update(env, post, { container_id: null, publish_attempted_at: null, locked_until: 0 });
    case "ERROR":
      console.warn("Instagram no pudo procesar", post.id, detail);
      throw new InstagramError(
        "rejected",
        "Instagram no ha podido procesar el video. Comprueba que sea MP4 o MOV, vertical y de menos de 15 minutos.",
      );
  }
  if (now - post.started_at > MAX_PROCESSING) {
    throw new InstagramError("rejected", "Instagram ha tardado demasiado en procesar el video.");
  }
  // Pasa al final de la fila, para que un video lento no retenga a los demás.
  return update(env, post, { locked_until: now });
}

async function handleFailure(env: Env, post: PostRow, error: unknown, now: number): Promise<void> {
  const failure =
    error instanceof InstagramError ? error : new InstagramError("transient", "Algo ha fallado en el panel.");
  if (failure !== error) console.error("publicar", post.id, error);

  if (failure.kind === "transient") {
    const tries = post.tries + 1;
    if (tries < MAX_TRIES) return update(env, post, { tries, locked_until: now + tries * MINUTE });
    // Se conserva el contenedor: si llegó a publicarse, Reintentar lo detecta.
    return update(env, post, { status: "failed", error: `${failure.message} Vuelve a intentarlo en un rato.`, locked_until: 0 });
  }
  if (failure.kind === "auth") {
    await env.DB.prepare("UPDATE accounts SET status = 'disconnected' WHERE id = ?").bind(post.account_id).run();
  }
  return update(env, post, {
    status: "failed",
    error: failure.kind === "auth" ? RECONNECT : failure.message,
    container_id: null,
    publish_attempted_at: null,
    locked_until: 0,
  });
}

function markPublished(env: Env, post: PostRow, permalink: string | null, now: number): Promise<void> {
  return update(env, post, { status: "published", published_at: now, permalink, error: null, locked_until: 0 });
}

async function update(env: Env, post: { id: string }, fields: Record<string, string | number | null>): Promise<void> {
  const columns = Object.keys(fields).map((column) => `${column} = ?`);
  await env.DB.prepare(`UPDATE posts SET ${columns} WHERE id = ?`)
    .bind(...Object.values(fields), post.id)
    .run();
}

/** Renueva el permiso más antiguo, de uno en uno. */
async function refreshPermission(env: Env, now: number): Promise<void> {
  const account = await env.DB.prepare(
    "SELECT * FROM accounts WHERE status = 'connected' AND token_refreshed_at < ? ORDER BY token_refreshed_at LIMIT 1",
  )
    .bind(now - REFRESH_EVERY)
    .first<AccountRow>();
  if (!account) return;
  const save = (sql: string, ...values: unknown[]) =>
    // Si entretanto se reconectó a mano, ese permiso nuevo es el que vale.
    env.DB.prepare(`UPDATE accounts SET ${sql} WHERE id = ? AND token = ?`).bind(...values, account.id, account.token).run();
  try {
    const instagram = new Instagram(env);
    const { token, expiresAt } = await instagram.refresh(await tokenOf(env, account));
    const profile = await instagram.profile(token).catch(() => account);
    await save(
      "username = ?, name = ?, picture = ?, token_expires_at = ?, token_refreshed_at = ?, token = ?",
      profile.username, profile.name, profile.picture, expiresAt, now, await encrypt(env.APP_SECRET!, token),
    );
  } catch (error) {
    if (!(error instanceof InstagramError)) throw error;
    if (error.kind === "auth") await save("status = 'disconnected'");
    // Otro fallo: se vuelve a probar dentro de una hora.
    else await save("token_refreshed_at = ?", now - REFRESH_EVERY + HOUR);
  }
}

async function deleteOldVideos(env: Env, now: number): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT id, NULL AS upload_id FROM posts WHERE status = 'published' AND has_file = 1 AND published_at < ? LIMIT 20",
  )
    .bind(now - KEEP_VIDEO)
    .all<{ id: string; upload_id: null }>();
  if (!results.length) return;
  await deleteFiles(env, results);
  await env.DB.prepare(`UPDATE posts SET has_file = 0 WHERE id IN (${results.map(() => "?")})`)
    .bind(...results.map((post) => post.id))
    .run();
}

async function deleteOldUploads(env: Env, now: number): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT id, upload_id FROM posts WHERE status = 'uploading' AND created_at < ? LIMIT 20",
  )
    .bind(now - KEEP_UPLOAD)
    .all<{ id: string; upload_id: string | null }>();
  if (!results.length) return;
  await deleteFiles(env, results);
  await env.DB.prepare(`DELETE FROM posts WHERE status = 'uploading' AND id IN (${results.map(() => "?")})`)
    .bind(...results.map((post) => post.id))
    .run();
}
