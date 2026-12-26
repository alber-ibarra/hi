import type { Account, AccountDetail, Post } from "../shared/types";
import { dayLabel, whenLabel } from "./format";
import { needsText } from "./queue";

/** Un video junto a la cuenta en la que sale. */
export interface Entry {
  account: Account;
  post: Post;
}

export interface Summary {
  /** Con hora prevista, el más cercano primero. */
  upcoming: Entry[];
  /** Ya publicados, el último primero. */
  recent: Entry[];
  queued: number;
  /** En cola y sin texto: no saldrán hasta que se escriba. */
  bare: number;
  failed: number;
  /** Publicados en los últimos siete días. */
  published: number;
  /** Los que salen hoy. */
  today: number;
  disconnected: Account[];
}

const WEEK_MS = 7 * 86_400_000;

export function summarize(details: AccountDetail[], now: number): Summary {
  const entries = details.flatMap(({ account, posts }) => posts.map((post) => ({ account, post })));
  const count = (test: (post: Post) => boolean) => entries.filter(({ post }) => test(post)).length;
  const upcoming = entries
    .filter(({ post }) => post.status === "queued" && post.expectedAt !== null)
    .sort((a, b) => a.post.expectedAt! - b.post.expectedAt!);
  const recent = entries
    .filter(({ post }) => post.status === "published")
    .sort((a, b) => b.post.publishedAt! - a.post.publishedAt!);
  return {
    upcoming,
    recent,
    queued: count((post) => post.status === "queued"),
    bare: count(needsText),
    failed: count((post) => post.status === "failed"),
    published: recent.filter(({ post }) => post.publishedAt! > now - WEEK_MS).length,
    today: upcoming.filter(({ post }) => dayLabel(post.expectedAt!, now) === "Hoy").length,
    disconnected: details.map(({ account }) => account).filter((account) => account.status === "disconnected"),
  };
}

const names = new Intl.ListFormat("es", { type: "conjunction" });

/** Lo primero que se lee al entrar: qué sale hoy y, si hace falta, qué hay que atender. */
export function headline(summary: Summary): string {
  const { today, disconnected, failed, bare } = summary;
  const out = today === 0 ? "Hoy no sale ningún video." : today === 1 ? "Hoy sale 1 video." : `Hoy salen ${today} videos.`;
  if (disconnected.length) return `${out} Hay que volver a conectar ${names.format(disconnected.map((account) => account.username))}.`;
  if (failed) return `${out} ${failed} no se ${failed === 1 ? "ha" : "han"} podido publicar.`;
  if (bare) return `${out} A ${bare} ${bare === 1 ? "le" : "les"} falta el texto.`;
  return out;
}

export function greeting(now: number): string {
  const hour = new Date(now).getHours();
  if (hour >= 6 && hour < 13) return "Buenos días";
  return hour >= 13 && hour < 21 ? "Buenas tardes" : "Buenas noches";
}

/** El estado de una cuenta en dos o tres palabras. */
export function statusOf(account: Account, now: number): { text: string; tone: "alert" | "warn" | "good" | "quiet" } {
  if (account.status === "disconnected") return { text: "Reconectar", tone: "alert" };
  if (account.failed) return { text: `${account.failed} con error`, tone: "alert" };
  if (account.paused) return { text: "En pausa", tone: "quiet" };
  if (account.nextAt) return { text: whenLabel(account.nextAt, now), tone: "good" };
  if (account.queued) return { text: "Por preparar", tone: "warn" };
  return { text: "Sin videos", tone: "quiet" };
}
