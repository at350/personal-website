import { beforeEach, describe, expect, it, vi } from "vitest";
import { standInForApp } from "@/lib/standInForApp";
import { SPREADS } from "@/magazine/folio";

const page = document.documentElement;
const APP = "http://localhost/assets/index-1.js";
const isStandingIn = () => !page.classList.contains("js");

standInForApp();

beforeEach(() => {
  page.className = "js";
  page.dataset.view = "single";
  // Set as text, so jsdom does not go and fetch the scripts.
  document.body.innerHTML = `
    <div id="first-page"></div>
    <div id="root"><div class="entry-press"></div><div class="prerender">${
      SPREADS.map(({ id }) => `<section id="spread-${id}"></section>`).join("")
    }</div></div>
    <script type="module" src="${APP}"></script>
    <script defer src="https://example.com/counter.js"></script>`;
});

const app = () => document.querySelector('script[type="module"]')!;
const lose = (element: Element) => element.dispatchEvent(new Event("error"));
const trip = (filename: string) => window.dispatchEvent(new ErrorEvent("error", { filename }));

describe("when the app never comes", () => {
  it("shows the printed issue if its file is lost", () => {
    lose(app());
    expect(isStandingIn()).toBe(true);
    expect(page.dataset.view).toBeUndefined();
    expect(document.getElementById("first-page")).toBeNull();
  });

  it("shows it if the browser cannot run the file", () => {
    trip(APP);
    expect(isStandingIn()).toBe(true);
  });

  it("opens it at the page the address names", () => {
    const shown: string[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) { shown.push(this.id); });
    window.history.replaceState(null, "", "/");
    lose(app());
    expect(shown).toEqual([]);
    page.classList.add("js");
    window.history.replaceState(null, "", "/resume/");
    lose(app());
    expect(shown).toEqual(["spread-resume"]);
    window.history.replaceState(null, "", "/");
  });

  it("goes there again once everything has loaded", () => {
    const shown: string[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) { shown.push(this.id); });
    const state = vi.spyOn(document, "readyState", "get").mockReturnValue("interactive");
    window.history.replaceState(null, "", "/library");
    lose(app());
    window.dispatchEvent(new Event("load"));
    expect(shown).toEqual(["spread-library", "spread-library"]);
    state.mockRestore();
    window.history.replaceState(null, "", "/");
  });

  it("does nothing when some other script fails", () => {
    lose(document.querySelector("script[defer]")!);
    trip("chrome-extension://x/content.js");
    expect(isStandingIn()).toBe(false);
    expect(document.getElementById("first-page")).not.toBeNull();
  });

  it("leaves an app that has already drawn its page alone", () => {
    document.getElementById("root")!.innerHTML = "<main></main>";
    trip(APP);
    expect(isStandingIn()).toBe(false);
  });
});
