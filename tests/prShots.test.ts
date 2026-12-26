import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const load = async () =>
  (await import(
    /* @vite-ignore */ pathToFileURL(resolve(process.cwd(), "scripts/pr-shots-comment.mjs")).href
  )) as {
    MARK: string;
    commentFor: (
      shots: { pages: number; changed: { name: string; before?: string; after?: string }[] },
      address: string,
    ) => string;
  };

const page = (n: number) => ({ name: `Page ${n}`, before: `${n}-before.webp`, after: `${n}-after.webp` });

describe("the pictures on a pull request", () => {
  it("says so when nothing looks different", async () => {
    const { MARK, commentFor } = await load();
    const comment = commentFor({ pages: 33, changed: [] }, "https://x.test");
    expect(comment.startsWith(MARK)).toBe(true);
    expect(comment).toContain("All 33 pages look the same");
    expect(comment).not.toContain("<img");
  });

  it("sets a page's two pictures side by side, and a new page's beside nothing", async () => {
    const { commentFor } = await load();
    const comment = commentFor(
      { pages: 33, changed: [page(1), { name: "Page 2", after: "2-after.webp" }] },
      "https://x.test/7",
    );
    expect(comment).toContain(
      '| <img src="https://x.test/7/1-before.webp" alt="Page 1, before"> | <img src="https://x.test/7/1-after.webp" alt="Page 1, after"> |',
    );
    expect(comment).toContain('| None | <img src="https://x.test/7/2-after.webp"');
    expect(comment).not.toContain("<details>");
  });

  it("folds a long list away after the first six", async () => {
    const { commentFor } = await load();
    const changed = Array.from({ length: 9 }, (_, i) => page(i + 1));
    const comment = commentFor({ pages: 33, changed }, "https://x.test");
    expect(comment).toContain("<summary>3 more</summary>");
    expect(comment.indexOf("**Page 7**")).toBeGreaterThan(comment.indexOf("<details>"));
  });
});
