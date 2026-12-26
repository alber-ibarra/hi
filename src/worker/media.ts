import { Hono } from "hono";
import { PUBLIC_ORIGIN } from "./accounts";
import { safeEqual, sign } from "./crypto";
import { ensureSchema, getSetting } from "./db";
import type { Env } from "./env";
import { videoKey } from "./files";

const LINK_MS = 6 * 60 * 60_000;

const signature = (env: Env, postId: string, expiry: string) =>
  sign(env.APP_SECRET ?? "", `video:${postId}:${expiry}`);

/** Dirección temporal desde la que Instagram descarga el video. */
export async function mediaUrl(env: Env, postId: string, now: number): Promise<string> {
  const origin = await getSetting(env.DB, PUBLIC_ORIGIN);
  const expiry = String(now + LINK_MS);
  return `${origin}/media/${expiry}/${await signature(env, postId, expiry)}/${postId}.mp4`;
}

function parseRange(header: string | null, size: number): { offset: number; length: number } | "invalid" | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? "");
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start > end ? "invalid" : { offset: start, length: end - start + 1 };
}

export async function serveVideo(env: Env, request: Request, postId: string): Promise<Response> {
  const file = await env.VIDEOS.head(videoKey(postId));
  if (!file) return new Response("Not found", { status: 404 });
  const headers = new Headers({
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "Content-Type": file.httpMetadata?.contentType ?? "video/mp4",
    "X-Content-Type-Options": "nosniff",
  });
  const range = parseRange(request.headers.get("Range"), file.size);
  if (range === "invalid") {
    headers.set("Content-Range", `bytes */${file.size}`);
    return new Response(null, { status: 416, headers });
  }
  headers.set("Content-Length", String(range?.length ?? file.size));
  if (range) headers.set("Content-Range", `bytes ${range.offset}-${range.offset + range.length - 1}/${file.size}`);
  const body =
    request.method === "HEAD" ? null : (await env.VIDEOS.get(videoKey(postId), range ? { range } : undefined))?.body;
  return new Response(body ?? null, { status: range ? 206 : 200, headers });
}

export const media = new Hono<{ Bindings: Env }>().get("/:expiry/:signature/:file", async (c) => {
  await ensureSchema(c.env.DB);
  const { expiry, signature: given, file } = c.req.param();
  const postId = file.replace(/\.mp4$/, "");
  const valid = await safeEqual(given, await signature(c.env, postId, expiry));
  if (!c.env.APP_SECRET || !valid || !(Number(expiry) > Date.now())) return c.text("Forbidden", 403);
  return serveVideo(c.env, c.req.raw, postId);
});
