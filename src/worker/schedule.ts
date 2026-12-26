import type { Schedule } from "../shared/types";
import { UserError } from "./errors";

const DAY = 86_400_000;
const MAX_TIMES = 24;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string): Intl.DateTimeFormat {
  let found = formatters.get(timezone);
  if (!found) {
    found = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timezone, found);
  }
  return found;
}

/** La hora de pared de la zona, expresada como si fuera UTC. */
function wallClock(ms: number, timezone: string): number {
  const part: Record<string, number> = {};
  for (const { type, value } of formatter(timezone).formatToParts(ms)) part[type] = Number(value);
  return Date.UTC(part.year!, part.month! - 1, part.day!, part.hour!, part.minute!, part.second!);
}

function offset(ms: number, timezone: string): number {
  return wallClock(ms, timezone) - Math.floor(ms / 1000) * 1000;
}

function toUtc(wall: number, timezone: string): number {
  const first = wall - offset(wall, timezone);
  const second = wall - offset(first, timezone);
  if (first === second) return first;
  // Si ninguna de las dos es estable, esa hora no existe ese día (cambio de
  // hora): la posterior equivale a retrasarla lo que se adelantó el reloj.
  return wall - offset(second, timezone) === second ? second : Math.max(first, second);
}

/** Turnos del día local que empieza en `midnight` (hora de pared como UTC). */
function slotsOfDay(schedule: Schedule, midnight: number): number[] {
  if (!schedule.days.includes(new Date(midnight).getUTCDay())) return [];
  return schedule.times.map((time) => {
    const [hours, minutes] = time.split(":").map(Number);
    return toUtc(midnight + (hours! * 60 + minutes!) * 60_000, schedule.timezone);
  });
}

function localMidnight(ms: number, timezone: string): number {
  return Math.floor(wallClock(ms, timezone) / DAY) * DAY;
}

/** Los próximos `count` turnos estrictamente posteriores a `after`. */
export function nextSlots(schedule: Schedule, after: number, count: number): number[] {
  const slots: number[] = [];
  if (!schedule.days.length || !schedule.times.length) return slots;
  for (let day = localMidnight(after, schedule.timezone); slots.length < count; day += DAY) {
    slots.push(...slotsOfDay(schedule, day).filter((slot) => slot > after));
  }
  return slots.slice(0, count);
}

/** El turno más reciente dentro de `(after, until]`, o `null`. */
export function lastSlot(schedule: Schedule, after: number, until: number): number | null {
  if (!schedule.days.length || !schedule.times.length) return null;
  const today = localMidnight(until, schedule.timezone);
  for (let back = 0; back <= 7; back++) {
    const passed = slotsOfDay(schedule, today - back * DAY).filter((slot) => slot <= until);
    const newest = passed.at(-1);
    if (newest !== undefined) return newest > after ? newest : null;
  }
  return null;
}

export function parseSchedule(input: unknown): Schedule {
  const { days, times, timezone } = (input ?? {}) as Partial<Record<keyof Schedule, unknown>>;
  if (!Array.isArray(days) || !days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)) {
    throw new UserError("Los días del horario no son válidos.");
  }
  if (!Array.isArray(times) || !times.every((time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(time)))) {
    throw new UserError("Alguna hora del horario no es válida.");
  }
  if (times.length > MAX_TIMES) throw new UserError(`Como máximo ${MAX_TIMES} horas por día.`);
  try {
    formatter(String(timezone));
  } catch {
    throw new UserError("La zona horaria no es válida.");
  }
  return {
    days: [...new Set(days as number[])].sort((a, b) => a - b),
    times: [...new Set(times as string[])].sort(),
    timezone: String(timezone),
  };
}
