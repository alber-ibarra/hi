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
