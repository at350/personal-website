import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* Most of the site's small type is set in --ink-3 at 11px, where WCAG AA asks
   for 4.5:1. The grey is easy to lighten by eye, so the ratio is pinned. */
const tokens = readFileSync("src/styles/tokens.css", "utf8");

const token = (name: string) => {
  const hex = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i").exec(tokens)?.[1];
  if (!hex) throw new Error(`tokens.css has no hex value for --${name}`);
  return hex;
};

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string) => {
  const [dark, light] = [luminance(token(a)), luminance(token(b))].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
};

describe("small grey type", () => {
  it.each([
    ["ink-3", "paper"],
    ["ink-3", "void"],
    ["ink-3", "paper-shade"],
    ["ink-3-on-dark", "ink"],
  ])("--%s on --%s clears 4.5:1", (ink, ground) => {
    expect(contrast(ink, ground)).toBeGreaterThanOrEqual(4.5);
  });
});
