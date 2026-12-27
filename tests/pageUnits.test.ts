import { describe, expect, it } from "vitest";
import { inPageUnits } from "../scripts/page-units-plugin.mjs";

describe("the page's own height as a unit", () => {
  it("lets a page say what one cqh is worth", () => {
    expect(inPageUnits("6cqh")).toBe("calc(6 * var(--cqh, 1cqh))");
    expect(inPageUnits("0.7cqh")).toBe("calc(0.7 * var(--cqh, 1cqh))");
  });

  it("reaches every part of a value, inside functions too", () => {
    expect(inPageUnits("max(8cqh, 28px) 7cqw 4.5cqh")).toBe(
      "max(calc(8 * var(--cqh, 1cqh)), 28px) 7cqw calc(4.5 * var(--cqh, 1cqh))",
    );
  });

  it("keeps the sign of a length", () => {
    expect(inPageUnits("-2cqh")).toBe("calc(-2 * var(--cqh, 1cqh))");
  });

  it("leaves everything else alone", () => {
    for (const value of ["7cqw", "100svh", "var(--h-6cqh)", 'url("a6cqh.png")']) {
      expect(inPageUnits(value)).toBe(value);
    }
  });
});
