import { describe, expect, test } from "vitest";
import type { Account, AccountDetail, Post } from "../src/shared/types";
import { greeting, headline, summarize } from "../src/web/overview";

// Lunes 11 de enero de 2027, 10:00.
const at = (day: number, hour: number) => new Date(2027, 0, day, hour).getTime();
const NOW = at(11, 10);

const post = (id: string, change: Partial<Post> = {}): Post => ({
  id, filename: `${id}.mp4`, size: 1, caption: "texto", noCaption: false, status: "queued", scheduledAt: null,
  expectedAt: null, hasFile: true, error: null, permalink: null, publishedAt: null, ...change,
});
const detail = (username: string, posts: Post[], change: Partial<Account> = {}): AccountDetail => ({
  account: {
    id: username, username, name: null, picture: null, status: "connected", paused: false, schedule: null,
    queued: posts.filter((item) => item.status === "queued").length,
    failed: posts.filter((item) => item.status === "failed").length,
    nextAt: null, ...change,
  },
  posts,
  slots: [],
});
const ids = (items: { post: Post }[]) => items.map((item) => item.post.id);

describe("resumen de todas las cuentas", () => {
  test("mixes the accounts, soonest first and latest published first", () => {
    const summary = summarize(
      [
        detail("a", [post("a1", { expectedAt: at(12, 9) }), post("a0", { status: "published", publishedAt: at(9, 9) })]),
        detail("b", [post("b1", { expectedAt: at(11, 19) }), post("b0", { status: "published", publishedAt: at(10, 9) })]),
      ],
      NOW,
    );
    expect(ids(summary.upcoming)).toEqual(["b1", "a1"]);
    expect(ids(summary.recent)).toEqual(["b0", "a0"]);
    expect(summary.upcoming[0]!.account.username).toBe("b");
  });

  test("counts what is queued, what lacks text and what was published this week", () => {
    const summary = summarize(
      [
        detail("a", [post("a1", { expectedAt: at(11, 19) }), post("a2", { caption: "" }), post("a3", { status: "uploading" })]),
        detail("b", [
          post("b1", { status: "published", publishedAt: at(5, 9) }),
          post("b2", { status: "published", publishedAt: at(4, 9) }),
          post("b3", { status: "failed" }),
        ]),
      ],
      NOW,
    );
    expect(summary).toMatchObject({ queued: 2, bare: 1, published: 1, failed: 1, today: 1, disconnected: [] });
  });

  test("leaves out of the calendar what has no time yet", () => {
    expect(summarize([detail("a", [post("a1"), post("a2", { status: "processing", expectedAt: NOW })])], NOW).upcoming).toEqual([]);
  });
});

describe("frase de inicio", () => {
  const say = (...details: AccountDetail[]) => headline(summarize(details, NOW));

  test("says what comes out today", () => {
    expect(say(detail("a", [post("a1", { expectedAt: at(11, 19) }), post("a2", { expectedAt: at(11, 21) })]))).toBe("Hoy salen 2 videos.");
    expect(say(detail("a", [post("a1", { expectedAt: at(11, 19) })]))).toBe("Hoy sale 1 video.");
    expect(say(detail("a", []))).toBe("Hoy no sale ningún video.");
  });

  test("adds what needs attention, the most serious first", () => {
    const failed = detail("a", [post("a1", { status: "failed" })]);
    const lost = detail("b", [], { status: "disconnected" });
    expect(say(failed)).toBe("Hoy no sale ningún video. 1 no se ha podido publicar.");
    expect(say(failed, lost)).toBe("Hoy no sale ningún video. Hay que volver a conectar b.");
    expect(say(detail("a", [post("a1", { caption: "" }), post("a2", { caption: "" })]))).toBe("Hoy no sale ningún video. A 2 les falta el texto.");
  });
});

test("greets according to the hour", () => {
  expect([6, 12, 13, 20, 21, 2].map((hour) => greeting(at(11, hour)))).toEqual([
    "Buenos días", "Buenos días", "Buenas tardes", "Buenas tardes", "Buenas noches", "Buenas noches",
  ]);
});
