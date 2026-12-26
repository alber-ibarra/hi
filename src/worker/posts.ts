import { Hono } from "hono";
import {
  MAX_CAPTION,
  MAX_VIDEO_BYTES,
  PART_BYTES,
  type AccountDetail,
  type Post,
  type PostStatus,
  type Schedule,
} from "../shared/types";
import { getAccount } from "./accounts";
import type { Env } from "./env";
import { UserError } from "./errors";
import { deleteFiles, videoKey } from "./files";
import { serveVideo } from "./media";
import { startNow } from "./publisher";
import { nextSlots } from "./schedule";

const HISTORY = 100;
const WEEK_MS = 7 * 86_400_000;
const TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime" };
/** Bloques con los que puede empezar un MP4 o MOV. */
const FIRST_ATOMS = new Set(["ftyp", "moov", "mdat", "wide", "free", "skip"]);
const NOT_FOUND = "Ese video ya no existe.";

interface PostRow {
  id: string;
  filename: string;
  size: number;
  caption: string;
  no_caption: number;
  status: PostStatus;
  scheduled_at: number | null;
  upload_id: string | null;
  has_file: number;
  publish_attempted_at: number | null;
  error: string | null;
  permalink: string | null;
  published_at: number | null;
}

const isReady = (row: PostRow) => row.status === "queued" && row.scheduled_at === null && (row.caption !== "" || row.no_caption);

/** Une cada video con la hora a la que se espera que salga. */
function withExpectedTimes(rows: PostRow[], schedule: Schedule | null, now: number): Post[] {
  const slots = schedule ? nextSlots(schedule, now, rows.filter(isReady).length) : [];
  return rows.map((row) => ({
    id: row.id,
    filename: row.filename,
    size: row.size,
    caption: row.caption,
    noCaption: Boolean(row.no_caption),
    status: row.status,
    scheduledAt: row.scheduled_at,
    expectedAt: (isReady(row) ? slots.shift() : row.scheduled_at) ?? null,
    hasFile: Boolean(row.has_file),
    error: row.error,
    permalink: row.permalink,
    publishedAt: row.published_at,
  }));
}

async function getPost(db: D1Database, id: string): Promise<PostRow> {
  const row = await db.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first<PostRow>();
  if (!row) throw new UserError(NOT_FOUND, 404);
  return row;
}

async function looksLikeVideo(env: Env, id: string): Promise<boolean> {
  const start = await env.VIDEOS.get(videoKey(id), { range: { offset: 0, length: 8 } });
  return start !== null && FIRST_ATOMS.has((await start.arrayBuffer().then((b) => new TextDecoder().decode(b))).slice(-4));
}

function parseDate(value: unknown, now: number): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new UserError("La fecha no es válida.");
  if (value < now - 60_000) throw new UserError("Esa fecha ya ha pasado.");
  return Math.floor(value);
}

export const posts = new Hono<{ Bindings: Env }>()
  .get("/accounts/:id", async (c) => {
    const now = Date.now();
    const account = await getAccount(c.env.DB, c.req.param("id"), now);
    const [pending, published] = await c.env.DB.batch<PostRow>([
      c.env.DB.prepare("SELECT * FROM posts WHERE account_id = ? AND status <> 'published' ORDER BY position, created_at").bind(account.id),
      c.env.DB.prepare("SELECT * FROM posts WHERE account_id = ? AND status = 'published' ORDER BY published_at DESC LIMIT ?").bind(account.id, HISTORY),
    ]);
    const schedule = account.status === "connected" && !account.paused ? account.schedule : null;
    const detail: AccountDetail = {
      account,
      posts: withExpectedTimes([...pending!.results, ...published!.results], schedule, now),
      slots: schedule ? nextSlots(schedule, now, 7 * schedule.times.length).filter((slot) => slot < now + WEEK_MS) : [],
    };
    return c.json(detail);
  })
  .put("/accounts/:id/order", async (c) => {
    const { ids } = await c.req.json<{ ids: unknown }>();
    if (!Array.isArray(ids)) throw new UserError("El orden no es válido.");
    await c.env.DB.prepare(
      `UPDATE posts SET position = (SELECT key FROM json_each(?1) WHERE value = posts.id)
       WHERE account_id = ?2 AND id IN (SELECT value FROM json_each(?1))`,
    )
      .bind(JSON.stringify(ids.map(String)), c.req.param("id"))
      .run();
    return c.json({ ok: true });
  })
  .post("/accounts/:id/posts", async (c) => {
    const now = Date.now();
    const account = await getAccount(c.env.DB, c.req.param("id"), now);
    const body = await c.req.json<{ filename?: unknown; size?: unknown }>();
    const filename = String(body.filename ?? "").slice(0, 200);
    const size = Number(body.size);
    const type = TYPES[filename.split(".").pop()!.toLowerCase()];
    if (!type) throw new UserError("Solo se admiten videos MP4 o MOV.");
    if (!Number.isInteger(size) || size <= 0) throw new UserError("El video está vacío.");
    if (size > MAX_VIDEO_BYTES) throw new UserError("Instagram no admite videos de más de 300 MB.", 413);

    const id = crypto.randomUUID();
    const upload = await c.env.VIDEOS.createMultipartUpload(videoKey(id), { httpMetadata: { contentType: type } });
    await c.env.DB.prepare(
      `INSERT INTO posts (id, account_id, filename, size, status, upload_id, created_at, position)
       VALUES (?1, ?2, ?3, ?4, 'uploading', ?5, ?6, (SELECT coalesce(max(position), 0) + 1 FROM posts WHERE account_id = ?2))`,
    )
      .bind(id, account.id, filename, size, upload.uploadId, now)
      .run();
    return c.json({ id });
  })
  .put("/posts/:id/parts/:number", async (c) => {
    const post = await getPost(c.env.DB, c.req.param("id"));
    const number = Number(c.req.param("number"));
    const length = Number(c.req.header("Content-Length"));
    if (!post.upload_id) throw new UserError("Esta subida ya ha terminado.", 409);
    if (!Number.isInteger(number) || number < 1 || number > Math.ceil(post.size / PART_BYTES) || !(length <= PART_BYTES)) {
      throw new UserError("Esa parte del video no es válida.");
    }
    const upload = c.env.VIDEOS.resumeMultipartUpload(videoKey(post.id), post.upload_id);
    return c.json(await upload.uploadPart(number, c.req.raw.body ?? new Uint8Array()));
  })
  .post("/posts/:id/complete", async (c) => {
    const post = await getPost(c.env.DB, c.req.param("id"));
    if (!post.upload_id) return c.json({ ok: true });
    const { parts } = await c.req.json<{ parts: R2UploadedPart[] }>();
    // Si la respuesta de un intento anterior se perdió, el archivo ya está.
    await c.env.VIDEOS.resumeMultipartUpload(videoKey(post.id), post.upload_id)
      .complete(parts)
      .catch((error) => console.warn("completar", post.id, error));
    const file = await c.env.VIDEOS.head(videoKey(post.id));
    const complete = file?.size === post.size;
    if (!complete || !(await looksLikeVideo(c.env, post.id))) {
      await deleteFiles(c.env, [post]);
      await c.env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(post.id).run();
      throw new UserError(complete ? "Ese archivo no es un video MP4 o MOV." : "La subida no llegó completa. Sube el video otra vez.");
    }
    await c.env.DB.prepare("UPDATE posts SET status = 'queued', has_file = 1, upload_id = NULL WHERE id = ? AND status = 'uploading'")
      .bind(post.id)
      .run();
    return c.json({ ok: true });
  })
  .patch("/posts/:id", async (c) => {
    const post = await getPost(c.env.DB, c.req.param("id"));
    const body = await c.req.json<{ caption?: unknown; noCaption?: unknown; scheduledAt?: unknown }>();
    if (post.status === "failed" && post.publish_attempted_at) {
      throw new UserError("Puede que este video ya esté en Instagram. Pulsa Reintentar para comprobarlo.", 409);
    }
    const fields: Record<string, string | number | null> = {};
    if (body.caption !== undefined) {
      fields.caption = String(body.caption).trim();
      if (fields.caption.length > MAX_CAPTION) throw new UserError(`El texto no puede pasar de ${MAX_CAPTION} caracteres.`);
    }
    if (body.noCaption !== undefined) fields.no_caption = body.noCaption ? 1 : 0;
    if (body.scheduledAt !== undefined) {
      fields.scheduled_at = parseDate(body.scheduledAt, Date.now());
      if (post.status === "failed") Object.assign(fields, { status: "queued", error: null, container_id: null });
    }
    const columns = Object.keys(fields);
    if (!columns.length) return c.json({ ok: true });
    const saved = await c.env.DB.prepare(
      `UPDATE posts SET ${columns.map((column) => `${column} = ?`)} WHERE id = ? AND status IN ('uploading', 'queued', 'failed')`,
    )
      .bind(...Object.values(fields), post.id)
      .run();
    if (!saved.meta.changes) throw new UserError("Este video ya se está publicando y no se puede cambiar.", 409);
    return c.json({ ok: true });
  })
  .delete("/posts/:id", async (c) => {
    const post = await getPost(c.env.DB, c.req.param("id"));
    const removed = await c.env.DB.prepare("DELETE FROM posts WHERE id = ? AND status <> 'processing'").bind(post.id).run();
    if (!removed.meta.changes) throw new UserError("Este video se está publicando. Espera a que termine.", 409);
    await deleteFiles(c.env, [post]);
    return c.json({ ok: true });
  })
  .post("/posts/:id/publish", async (c) => {
    const id = c.req.param("id");
    await startNow(c.env, id, Date.now());
    const post = await getPost(c.env.DB, id);
    if (post.status === "failed") throw new UserError(post.error ?? "No se ha podido publicar.", 409);
    return c.json({ ok: true });
  })
  .get("/posts/:id/video", (c) => serveVideo(c.env, c.req.raw, c.req.param("id")));
