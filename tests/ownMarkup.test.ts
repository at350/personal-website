import { afterEach, expect, it, vi } from "vitest";

/** The module as a page just opened has it. */
async function fresh() {
  vi.resetModules();
  return (await import("@/lib/ownMarkup")).ownMarkup;
}
afterEach(() => vi.unstubAllGlobals());

it("hands the text back where the browser has no Trusted Types", async () => {
  const ownMarkup = await fresh();
  expect(ownMarkup("first-page", "<p>hi</p>")).toBe("<p>hi</p>");
});

it("asks for each name once, however often it is used", async () => {
  const createPolicy = vi.fn((name: string, rules: { createHTML(html: string): string }) => ({
    createHTML: (html: string) => ({ name, html: rules.createHTML(html) }),
  }));
  vi.stubGlobal("trustedTypes", { createPolicy });
  const ownMarkup = await fresh();
  expect(ownMarkup("printed-copy", "<p>one</p>")).toEqual({ name: "printed-copy", html: "<p>one</p>" });
  expect(ownMarkup("printed-copy", "<p>two</p>")).toEqual({ name: "printed-copy", html: "<p>two</p>" });
  expect(ownMarkup("first-page", "<p>three</p>")).toEqual({ name: "first-page", html: "<p>three</p>" });
  expect(createPolicy.mock.calls.map(([name]) => name)).toEqual(["printed-copy", "first-page"]);
});
