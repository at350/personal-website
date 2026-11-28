import { describe, expect, it } from "vitest";
import { seasonDateline } from "@/lib/season";

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12);

describe("seasonDateline", () => {
  it.each([
    [at(2027, 1, 15), "WINTER 2027"],
    [at(2027, 2, 28), "WINTER 2027"],
    [at(2027, 3, 1), "SPRING 2027"],
    [at(2027, 5, 31), "SPRING 2027"],
    [at(2027, 6, 1), "SUMMER 2027"],
    [at(2027, 8, 31), "SUMMER 2027"],
    [at(2026, 9, 1), "FALL 2026"],
    [at(2026, 11, 30), "FALL 2026"],
    [at(2026, 12, 1), "WINTER 2026"],
    [at(2026, 12, 31), "WINTER 2026"],
  ])("%s → %s", (date, expected) => {
    expect(seasonDateline(date)).toBe(expected);
  });
});
