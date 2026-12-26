import { describe, expect, test } from "vitest";
import type { Post } from "../src/shared/types";
import { dayLabel, describeSchedule, perWeek } from "../src/web/format";
import { groupQueue, moved } from "../src/web/queue";

const make = (id: string, fields: Partial<Post> = {}): Post => ({
  id, filename: `${id}.mp4`, size: 1, caption: "texto", noCaption: false, status: "queued",
  scheduledAt: null, expectedAt: null, hasFile: true, error: null, permalink: null, publishedAt: null, ...fields,
});
const NOW = new Date(2027, 0, 11, 10, 0).getTime();
const at = (day: number, hour: number) => new Date(2027, 0, day, hour).getTime();

describe("textos", () => {
  const schedule = { days: [0, 1, 2, 3, 4, 5, 6], times: ["12:00", "19:00"], timezone: "Europe/Madrid" };
  test.each([
    [schedule, "Todos los días a las 12:00 y 19:00"],
    [{ ...schedule, days: [1, 2, 3, 4, 5], times: ["09:00"] }, "De lunes a viernes a las 09:00"],
    [{ ...schedule, days: [0, 1, 3], times: ["09:00"] }, "Lunes, miércoles y domingo a las 09:00"],
    [{ ...schedule, times: [] }, null],
    [{ ...schedule, days: [] }, null],
    [null, null],
  ])("describes the timetable %#", (value, text) => expect(describeSchedule(value)).toBe(text));

  test("counts turns per week", () => expect(perWeek(schedule)).toBe(14));

  test("names nearby days", () => {
    expect(dayLabel(at(11, 23), NOW)).toBe("Hoy");
    expect(dayLabel(at(12, 1), NOW)).toBe("Mañana");
    expect(dayLabel(at(14, 1), NOW)).toBe("Jueves 14 de enero");
  });
});

describe("cola", () => {
  test("puts what needs attention first and then each day in time order", () => {
    const groups = groupQueue(
      [
        make("tarde", { expectedAt: at(11, 19) }),
        make("con-fecha", { scheduledAt: at(11, 13), expectedAt: at(11, 13) }),
        make("manana", { expectedAt: at(12, 12) }),
        make("sin-texto", { caption: "" }),
        make("subiendo", { status: "uploading", hasFile: false }),
        make("error", { status: "failed", error: "x" }),
        make("publicando", { status: "processing" }),
        make("hecho", { status: "published" }),
      ],
      NOW,
    );
    expect(groups.map((g) => [g.title, g.posts.map((p) => p.id)])).toEqual([
      ["No se han publicado", ["error"]],
      ["Publicándose ahora", ["publicando"]],
      ["Falta el texto", ["sin-texto"]],
      ["Subiendo", ["subiendo"]],
      ["Hoy", ["con-fecha", "tarde"]],
      ["Mañana", ["manana"]],
    ]);
  });

  test("a video with its own date and no text keeps its place in the calendar", () => {
    const groups = groupQueue([make("a", { caption: "", scheduledAt: at(11, 13), expectedAt: at(11, 13) })], NOW);
    expect(groups.map((g) => g.title)).toEqual(["Hoy"]);
  });

  test("ready videos without an hour wait together", () => {
    expect(groupQueue([make("a")], NOW).map((g) => g.title)).toEqual(["En espera"]);
  });

  test("moving a video only swaps it with others that follow the timetable", () => {
    const posts = [make("a"), make("bare", { caption: "" }), make("dated", { scheduledAt: 1, expectedAt: 1 }), make("b"), make("c")];
    expect(moved(posts, "b", "a")).toEqual(["b", "a", "bare", "dated", "c"]);
    expect(moved(posts, "a", "c")).toEqual(["bare", "dated", "b", "c", "a"]);
  });
});
