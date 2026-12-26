import type { Post } from "../shared/types";
import { dayLabel } from "./format";

export type GroupKind = "failed" | "processing" | "bare" | "uploading" | "day" | "waiting";

export interface Group {
  kind: GroupKind;
  title: string;
  posts: Post[];
}

const hasText = (post: Post) => post.caption !== "" || post.noCaption;

/** Sigue el orden de la cola: tiene texto y no tiene fecha propia. */
export const followsTimetable = (post: Post) =>
  post.status === "queued" && post.scheduledAt === null && hasText(post);

/** Lo que pide atención va primero; después, cada día en orden. */
export function groupQueue(posts: Post[], now: number): Group[] {
  const groups = new Map<string, Group>();
  const add = (kind: GroupKind, title: string, post: Post) => {
    const group = groups.get(title) ?? { kind, title, posts: [] };
    group.posts.push(post);
    groups.set(title, group);
  };
  const pending = posts.filter((post) => post.status === "queued");
  const bare = (post: Post) => post.scheduledAt === null && !hasText(post);

  for (const post of posts) if (post.status === "failed") add("failed", "No se han publicado", post);
  for (const post of posts) if (post.status === "processing") add("processing", "Publicándose ahora", post);
  for (const post of pending) if (bare(post)) add("bare", "Falta el texto", post);
  for (const post of posts) if (post.status === "uploading") add("uploading", "Subiendo", post);
  const timed = pending.filter((post) => !bare(post) && post.expectedAt !== null);
  timed.sort((a, b) => a.expectedAt! - b.expectedAt!);
  for (const post of timed) add("day", dayLabel(post.expectedAt!, now), post);
  for (const post of pending) if (!bare(post) && post.expectedAt === null) add("waiting", "En espera", post);
  return [...groups.values()];
}

/** Nuevo orden de toda la cola tras llevar `id` al lugar de `target`. */
export function moved(posts: Post[], id: string, target: string): string[] {
  const ids = posts.filter((post) => post.status !== "published").map((post) => post.id);
  const from = ids.indexOf(id);
  const to = ids.indexOf(target);
  ids.splice(from, 1);
  ids.splice(to, 0, id);
  return ids;
}
