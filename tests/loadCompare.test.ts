import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const { isSlower, median } = (await import(
  /* @vite-ignore */ pathToFileURL(resolve(process.cwd(), "scripts/load-compare.mjs")).href
)) as {
  isSlower: (before: number, after: number) => boolean;
  median: (values: number[]) => number;
};

describe("two builds on a slow line", () => {
  it("takes the middle time, so one slow run does not count", () => {
    expect(median([1900, 9000, 1910])).toBe(1910);
    expect(median([1, 4, 2, 3])).toBe(2.5);
  });

  it("calls a build slower only when a visitor would notice", () => {
    expect(isSlower(1000, 1110)).toBe(true);
    // A big share of a short wait, and a small share of a long one.
    expect(isSlower(500, 590)).toBe(false);
    expect(isSlower(3000, 3140)).toBe(false);
    expect(isSlower(3000, 2000)).toBe(false);
  });
});
