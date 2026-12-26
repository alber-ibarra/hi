import { describe, expect, test } from "vitest";
import { lastSlot, nextSlots, parseSchedule } from "../src/worker/schedule";

const at = (iso: string) => Date.parse(iso);
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const mexico = { days: EVERY_DAY, times: ["12:00", "19:00"], timezone: "America/Mexico_City" };
const madrid = { days: EVERY_DAY, times: ["12:00"], timezone: "Europe/Madrid" };

describe("nextSlots", () => {
  test("gives the coming local times in order", () => {
    // Ciudad de México es UTC-6 todo el año.
    expect(nextSlots(mexico, at("2027-01-10T18:30:00Z"), 3).map(iso)).toEqual([
      "2027-01-11T01:00:00.000Z",
      "2027-01-11T18:00:00.000Z",
      "2027-01-12T01:00:00.000Z",
    ]);
  });

  test("excludes the exact starting moment", () => {
    expect(iso(nextSlots(mexico, at("2027-01-10T18:00:00Z"), 1)[0]!)).toBe("2027-01-11T01:00:00.000Z");
  });

  test("only uses the chosen weekdays, in local time", () => {
    // Lunes 2027-01-11, 19:00 local ya es martes en UTC.
    const mondays = { ...mexico, days: [1], times: ["19:00"] };
    expect(nextSlots(mondays, at("2027-01-10T00:00:00Z"), 2).map(iso)).toEqual([
      "2027-01-12T01:00:00.000Z",
      "2027-01-19T01:00:00.000Z",
    ]);
  });

  test("keeps the local hour when clocks go forward", () => {
    expect(nextSlots(madrid, at("2027-03-27T00:00:00Z"), 3).map(iso)).toEqual([
      "2027-03-27T11:00:00.000Z",
      "2027-03-28T10:00:00.000Z",
      "2027-03-29T10:00:00.000Z",
    ]);
  });

  test("keeps the local hour when clocks go back", () => {
    expect(nextSlots(madrid, at("2027-10-30T00:00:00Z"), 3).map(iso)).toEqual([
      "2027-10-30T10:00:00.000Z",
      "2027-10-31T11:00:00.000Z",
      "2027-11-01T11:00:00.000Z",
    ]);
  });

  test("moves a local time that does not exist to one hour later, once", () => {
    const night = { ...madrid, times: ["02:30"] };
    expect(nextSlots(night, at("2027-03-27T12:00:00Z"), 2).map(iso)).toEqual([
      "2027-03-28T01:30:00.000Z",
      "2027-03-29T00:30:00.000Z",
    ]);
  });

  test("is empty without days or times", () => {
    expect(nextSlots({ ...mexico, times: [] }, 0, 5)).toEqual([]);
    expect(nextSlots({ ...mexico, days: [] }, 0, 5)).toEqual([]);
  });
});

describe("lastSlot", () => {
  test("returns only the newest of several missed slots", () => {
    expect(iso(lastSlot(mexico, at("2027-01-08T00:00:00Z"), at("2027-01-10T18:05:00Z")))).toBe(
      "2027-01-10T18:00:00.000Z",
    );
  });

  test("includes the end and excludes the start", () => {
    const slot = at("2027-01-10T18:00:00Z");
    expect(lastSlot(mexico, slot - 1, slot)).toBe(slot);
    expect(lastSlot(mexico, slot, slot + 60_000)).toBeNull();
  });

  test("is null without a timetable", () => {
    expect(lastSlot({ ...mexico, times: [] }, 0, at("2027-01-10T18:00:00Z"))).toBeNull();
  });
});

describe("parseSchedule", () => {
  test("sorts and removes repeated days and times", () => {
    expect(
      parseSchedule({ days: [5, 1, 5], times: ["19:00", "09:30", "19:00"], timezone: "Europe/Madrid" }),
    ).toEqual({ days: [1, 5], times: ["09:30", "19:00"], timezone: "Europe/Madrid" });
  });

  test.each([
    ["hora imposible", { days: [1], times: ["24:00"], timezone: "Europe/Madrid" }],
    ["hora mal escrita", { days: [1], times: ["9:5"], timezone: "Europe/Madrid" }],
    ["día imposible", { days: [7], times: ["09:00"], timezone: "Europe/Madrid" }],
    ["zona inventada", { days: [1], times: ["09:00"], timezone: "Marte/Base" }],
    ["demasiadas horas", { days: [1], times: Array.from({ length: 25 }, (_, i) => `0${i % 10}:${10 + i}`), timezone: "Europe/Madrid" }],
    ["nada", null],
  ])("rejects: %s", (_name, input) => {
    expect(() => parseSchedule(input)).toThrow();
  });
});
