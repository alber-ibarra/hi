import { describe, expect, test } from "vitest";
import type { Post } from "../src/shared/types";
import { dayLabel, describeSchedule, perWeek, untilLabel } from "../src/web/format";
import { arrange, moved } from "../src/web/queue";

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

test("says until when there are videos, in natural Spanish", () => {
  expect(untilLabel(at(11, 19), NOW)).toBe("hoy a las 19:00");
  expect(untilLabel(at(12, 9), NOW)).toBe("mañana a las 09:00");
  expect(untilLabel(at(14, 12), NOW)).toBe("el jueves 14 de enero a las 12:00");
});

describe("cola", () => {
  const ids = (posts: Post[]) => posts.map((post) => post.id);

  test("separates what needs attention from what already has its hour", () => {
    const { groups, week } = arrange(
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
      [], NOW,
    );
    expect(groups.map((g) => [g.kind, ids(g.posts)])).toEqual([
      ["failed", ["error"]],
      ["processing", ["publicando"]],
      ["bare", ["sin-texto"]],
      ["uploading", ["subiendo"]],
    ]);
    expect(week.map((day) => day.label)).toEqual(["Hoy", "Mañana", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]);
    expect(week[0]!.items.map((item) => item.post?.id)).toEqual(["con-fecha", "tarde"]);
    expect(week[1]!.items.map((item) => item.post?.id)).toEqual(["manana"]);
  });

  test("shows the free turns of the week next to the taken ones", () => {
    const { week } = arrange([make("a", { expectedAt: at(11, 12) })], [at(11, 12), at(11, 19), at(12, 12)], NOW);
    expect(week[0]!.items).toEqual([
      { time: at(11, 12), post: expect.objectContaining({ id: "a" }) },
      { time: at(11, 19), post: null },
    ]);
    expect(week[1]!.items).toEqual([{ time: at(12, 12), post: null }]);
  });

  test("a video with a fixed date does not use up the turn at the same hour", () => {
    const { week } = arrange([make("f", { scheduledAt: at(11, 12), expectedAt: at(11, 12) })], [at(11, 12)], NOW);
    expect(week[0]!.items.map((item) => item.post?.id ?? "libre")).toEqual(["f", "libre"]);
  });

  test("keeps what is more than a week away in order", () => {
    const { week, later } = arrange(
      [make("lejos", { expectedAt: at(25, 12) }), make("cerca", { expectedAt: at(18, 1) }), make("domingo", { expectedAt: at(17, 23) })],
      [], NOW,
    );
    expect(ids(later)).toEqual(["cerca", "lejos"]);
    expect(week[6]!.items.map((item) => item.post?.id)).toEqual(["domingo"]);
  });

  test("a video with its own date and no text keeps its place in the calendar", () => {
    const { groups, week } = arrange([make("a", { caption: "", scheduledAt: at(11, 13), expectedAt: at(11, 13) })], [], NOW);
    expect(groups).toEqual([]);
    expect(week[0]!.items).toHaveLength(1);
  });

  test("ready videos without an hour wait together", () => {
    expect(arrange([make("a")], [], NOW).groups.map((g) => g.kind)).toEqual(["waiting"]);
  });

  test("moving a video only swaps it with others that follow the timetable", () => {
    const posts = [make("a"), make("bare", { caption: "" }), make("dated", { scheduledAt: 1, expectedAt: 1 }), make("b"), make("c")];
    expect(moved(posts, "b", "a")).toEqual(["b", "a", "bare", "dated", "c"]);
    expect(moved(posts, "a", "c")).toEqual(["bare", "dated", "b", "c", "a"]);
  });
});
