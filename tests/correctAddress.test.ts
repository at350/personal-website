import { afterEach, describe, expect, it } from "vitest";
import { correctAddress, pageMeantBy } from "@/lib/correctAddress";
import { staticRoutes } from "@/prerender/entry";

const pages = staticRoutes();

describe("the page an address was meant to name", () => {
  it("leaves the address of every printed page alone", () => {
    for (const page of pages) expect(pageMeantBy(page), page).toBeNull();
    expect(pageMeantBy("/projects/")).toBeNull();
  });

  it.each([
    ["typed in capitals", (page: string) => page.toUpperCase()],
    ["followed by a full stop", (page: string) => `${page}.`],
    ["followed by a bracket and a comma", (page: string) => `${page}),`],
    ["followed by a space", (page: string) => `${page}%20`],
    ["followed by a space nobody sees", (page: string) => `${page}%E2%80%8B`],
    ["with a slash too many", (page: string) => (page === "/" ? page : `/${page}`)],
    ["with its file's name", (page: string) => (page === "/" ? "/index.html" : `${page}.html`)],
  ])("finds every page %s", (_, mistype) => {
    // The cover has no letters to capitalise, and opens at "//" as it is.
    for (const page of pages.filter((page) => mistype(page) !== page)) {
      expect(pageMeantBy(mistype(page)), mistype(page)).toBe(page);
    }
  });

  it.each(["/no-such-page", "/projects/nope", "/resume/2025", "/resumes", "/%E0%A4%A"])(
    "does not guess at %s",
    (path) => expect(pageMeantBy(path)).toBeNull(),
  );
});

describe("the address bar", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("is put right, and keeps the rest of the address and the history entry", () => {
    window.history.replaceState({ usr: 1 }, "", "/Resume.?from=card#abbvie");
    const entries = window.history.length;
    correctAddress();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/resume?from=card#abbvie",
    );
    expect(window.history.state).toEqual({ usr: 1 });
    expect(window.history.length).toBe(entries);
  });

  it("is left alone when the site has no such page", () => {
    window.history.replaceState(null, "", "/No-Such-Page");
    correctAddress();
    expect(window.location.pathname).toBe("/No-Such-Page");
  });
});
