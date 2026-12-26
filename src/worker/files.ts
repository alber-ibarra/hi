import type { Env } from "./env";

export const videoKey = (postId: string) => `videos/${postId}`;

/** Borra el archivo de cada video, y las subidas que quedaron a medias. */
export async function deleteFiles(env: Env, posts: { id: string; upload_id: string | null }[]): Promise<void> {
  if (!posts.length) return;
  for (const post of posts) {
    if (!post.upload_id) continue;
    // Falla si la subida ya se completó o caducó: no queda nada que borrar.
    await env.VIDEOS.resumeMultipartUpload(videoKey(post.id), post.upload_id).abort().catch(() => undefined);
  }
  for (let i = 0; i < posts.length; i += 1000) {
    await env.VIDEOS.delete(posts.slice(i, i + 1000).map((post) => videoKey(post.id)));
  }
}
