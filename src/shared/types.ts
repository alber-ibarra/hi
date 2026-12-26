/** Tipos y límites compartidos entre el servidor y la web. */

export const MAX_VIDEO_BYTES = 300_000_000;
export const MIN_VIDEO_SECONDS = 3;
export const MAX_VIDEO_SECONDS = 15 * 60;
export const MAX_CAPTION = 2200;
export const PART_BYTES = 10 * 1024 * 1024;

export interface Schedule {
  /** 0 = domingo … 6 = sábado. */
  days: number[];
  /** Horas locales "HH:MM", ordenadas y sin repetir. */
  times: string[];
  /** Zona horaria IANA, p. ej. "America/Mexico_City". */
  timezone: string;
}

export type AccountStatus = "connected" | "disconnected";

export interface Account {
  id: string;
  username: string;
  name: string | null;
  picture: string | null;
  status: AccountStatus;
  paused: boolean;
  schedule: Schedule | null;
  /** Videos esperando su turno. */
  queued: number;
  failed: number;
  /** Cuándo sale el próximo video, si hay alguno listo. */
  nextAt: number | null;
}

/**
 * uploading → queued → processing → published
 * y `failed` desde cualquier intento de publicar.
 */
export type PostStatus = "uploading" | "queued" | "processing" | "published" | "failed";

export interface Post {
  id: string;
  filename: string;
  size: number;
  caption: string;
  /** Marcado para salir sin texto a propósito. */
  noCaption: boolean;
  status: PostStatus;
  /** Fecha propia, si la tiene. */
  scheduledAt: number | null;
  /** Cuándo se espera que salga, por fecha propia o por horario. */
  expectedAt: number | null;
  hasFile: boolean;
  error: string | null;
  permalink: string | null;
  publishedAt: number | null;
}

export interface AccountDetail {
  account: Account;
  posts: Post[];
  /** Turnos del horario en los próximos siete días. */
  slots: number[];
}

export interface PanelState {
  accounts: Account[];
  /** Dirección que hay que registrar en la app de Meta. */
  redirectUri: string;
  missing: string[];
}
