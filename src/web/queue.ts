import type { Post } from "../shared/types";
import { DAY_NAMES } from "./format";

export type GroupKind = "failed" | "processing" | "bare" | "uploading" | "waiting";

/** Videos que no tienen hora: piden algo o están en marcha. */
export interface Group {
  kind: GroupKind;
  posts: Post[];
}

export interface Day {
  label: string;
  date: Date;
  /** `post` es `null` cuando el turno está libre. */
  items: { time: number; post: Post | null }[];
}

const hasText = (post: Post) => post.caption !== "" || post.noCaption;
export const needsText = (post: Post) => post.status === "queued" && post.scheduledAt === null && !hasText(post);

/** Sigue el orden de la cola: tiene texto y no tiene fecha propia. */
export const followsTimetable = (post: Post) =>
  post.status === "queued" && post.scheduledAt === null && hasText(post);

const TESTS: Record<GroupKind, (post: Post) => boolean> = {
  failed: (post) => post.status === "failed",
  processing: (post) => post.status === "processing",
  bare: needsText,
  uploading: (post) => post.status === "uploading",
  waiting: (post) => post.status === "queued" && !needsText(post) && post.expectedAt === null,
};

export function arrange(posts: Post[], slots: number[], now: number): { groups: Group[]; week: Day[]; later: Post[] } {
  const groups = (Object.keys(TESTS) as GroupKind[])
    .map((kind) => ({ kind, posts: posts.filter(TESTS[kind]) }))
    .filter((group) => group.posts.length > 0);

  const today = new Date(now);
  const week: Day[] = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const name = DAY_NAMES[date.getDay()]!;
    const label = ["Hoy", "Mañana"][offset] ?? name.charAt(0).toUpperCase() + name.slice(1);
    return { label, date, items: [] };
  });
  const dayOf = (time: number) => week.find((day) => day.date.toDateString() === new Date(time).toDateString());

  const timed = posts.filter((post) => post.status === "queued" && !needsText(post) && post.expectedAt !== null);
  timed.sort((a, b) => a.expectedAt! - b.expectedAt!);
  const later: Post[] = [];
  for (const post of timed) {
    const day = dayOf(post.expectedAt!) ?? (post.expectedAt! <= now ? week[0] : undefined);
    if (day) day.items.push({ time: post.expectedAt!, post });
    else later.push(post);
  }
  // Solo los videos que siguen el horario ocupan turno; una fecha fija no.
  const taken = new Set(timed.filter(followsTimetable).map((post) => post.expectedAt));
  for (const time of slots) if (!taken.has(time)) dayOf(time)?.items.push({ time, post: null });
  for (const day of week) day.items.sort((a, b) => a.time - b.time);
  return { groups, week, later };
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
