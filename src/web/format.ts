import type { Schedule } from "../shared/types";

/** En el orden en que se leen aquí: la semana empieza en lunes. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
export const DAY_NAMES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const list = new Intl.ListFormat("es", { type: "conjunction" });
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function describeSchedule(schedule: Schedule | null): string | null {
  if (!schedule?.days.length || !schedule.times.length) return null;
  const days = WEEK.filter((day) => schedule.days.includes(day));
  const text =
    days.length === 7
      ? "todos los días"
      : days.join() === "1,2,3,4,5"
        ? "de lunes a viernes"
        : list.format(days.map((day) => DAY_NAMES[day]!));
  return capital(`${text} a las ${list.format(schedule.times)}`);
}

export const perWeek = (schedule: Schedule) => schedule.days.length * schedule.times.length;

const dayKey = (ms: number) => new Date(ms).toDateString();

export function dayLabel(ms: number, now: number): string {
  if (dayKey(ms) === dayKey(now)) return "Hoy";
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (dayKey(ms) === tomorrow.toDateString()) return "Mañana";
  return capital(new Date(ms).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" }).replace(",", ""));
}

export const timeLabel = (ms: number) =>
  new Date(ms).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const whenLabel = (ms: number, now: number) => `${dayLabel(ms, now)}, ${timeLabel(ms)}`;

/** Para seguir a "hasta": "mañana a las 12:00", "el jueves 14 de enero a las 12:00". */
export function untilLabel(ms: number, now: number): string {
  const day = dayLabel(ms, now).toLowerCase();
  return `${day === "hoy" || day === "mañana" ? day : `el ${day}`} a las ${timeLabel(ms)}`;
}

/** Valor para un campo `datetime-local`, en hora del navegador. */
export function toLocalInput(ms: number): string {
  const date = new Date(ms);
  return new Date(ms - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
