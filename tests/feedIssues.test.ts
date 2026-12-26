import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

type Outcome = { feed: string; ok: boolean; paid: boolean };
let plan: (outcomes: Outcome[], open: string[], before: string[][]) => { feed: string; do: string }[];
let titleFor: (feed: string) => string;

beforeAll(async () => {
  ({ plan, titleFor } = await import(
    /* @vite-ignore */ pathToFileURL(resolve(process.cwd(), "scripts/feed-issues.mjs")).href
  ));
});

const missed: Outcome = { feed: "letterboxd", ok: false, paid: false };
const LEFT = ["No answer from letterboxd"];

describe("an issue for a feed that has stopped", () => {
  it("waits for a third miss in a row from a free feed", () => {
    expect(plan([missed], [], [])).toEqual([]);
    expect(plan([missed], [], [LEFT])).toEqual([]);
    expect(plan([missed], [], [LEFT, []])).toEqual([]);
    expect(plan([missed], [], [LEFT, ["No answer from goodreads"]])).toEqual([]);
    expect(plan([missed], [], [LEFT, LEFT])).toEqual([{ feed: "letterboxd", do: "open" }]);
  });

  it("does not wait with a paid feed, which is asked twice a week", () => {
    expect(plan([{ feed: "x", ok: false, paid: true }], [], [])).toEqual([{ feed: "x", do: "open" }]);
  });

  it("opens one, not one for each run", () => {
    expect(plan([missed], [titleFor("letterboxd")], [LEFT, LEFT])).toEqual([]);
  });

  it("closes it when the feed is back, and leaves the others", () => {
    const open = [titleFor("letterboxd"), titleFor("goodreads")];
    expect(plan([{ ...missed, ok: true }], open, [])).toEqual([{ feed: "letterboxd", do: "close" }]);
    expect(plan([{ ...missed, ok: true }], [], [])).toEqual([]);
  });
});
