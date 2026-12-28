import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readdirSync("src/styles", { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".css"))
  .map((file) => ({ file, css: readFileSync(`src/styles/${file}`, "utf8") }));

/** The weights of Newsreader the page loads, and whether each is there in
    both the upright and the italic. */
const loaded = [
  ...readFileSync("src/main.tsx", "utf8").matchAll(
    /import "@fontsource\/newsreader\/(\d+)(-italic)?\.css"/g,
  ),
].map(([, weight, italic]) => `${weight}${italic ?? ""}`);

describe("the text font", () => {
  it("comes in the regular weight, upright and italic", () => {
    expect(loaded).toEqual(["400", "400-italic"]);
  });

  it("is asked for in no other weight", () => {
    const rules = styles.flatMap(({ file, css }) =>
      [...css.replace(/\/\*[^]*?\*\//g, "").matchAll(/([^{};]+)\{([^{}]*)\}/g)]
        .filter(([, , body]) => /font(?:-family)?\s*:[^;]*var\(--font-body\)/.test(body!))
        .map(([, selector, body]) => ({
          rule: `${file} ${selector!.trim()}`,
          weight: /font-weight\s*:\s*([^;]+)/.exec(body!)?.[1]?.trim() ?? "400",
        })),
    );
    expect(rules.length).toBeGreaterThan(5);
    expect(rules.filter(({ weight }) => !["400", "normal"].includes(weight))).toEqual([]);
  });
});
