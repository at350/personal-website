import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { layOutFirstPage } from "@/single/firstPage";
import { render as print } from "@/prerender/entry";
import { SinglePageView } from "@/single/SinglePageView";

/* The masthead rises once on a phone: on the printed page, before the app is
   there, and never again on the live one that replaces it. */

interface Played {
  target: Element;
  finish: () => Promise<void>;
}
let played: Played[] = [];

beforeEach(() => {
  played = [];
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: media.includes("coarse") || media.includes("hover: none"),
    media,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
  const running = new WeakMap<Element, Animation[]>();
  Element.prototype.animate = function animate() {
    let settle = () => {};
    const finished = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const animation = { finished, onfinish: null as (() => void) | null, cancel: vi.fn() };
    running.set(this, [animation as unknown as Animation]);
    played.push({
      target: this,
      finish: async () => {
        running.set(this, []);
        animation.onfinish?.();
        settle();
        await finished;
        await Promise.resolve();
      },
    });
    return animation as unknown as Animation;
  };
  Element.prototype.getAnimations = function getAnimations() {
    return running.get(this) ?? [];
  };
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  delete document.documentElement.dataset.view;
  delete (Element.prototype as Partial<Element>).animate;
  delete (Element.prototype as Partial<Element>).getAnimations;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A phone's document once the parser has passed the printed page. */
function parsed(printed = true) {
  document.documentElement.dataset.view = "single";
  document.body.innerHTML =
    (printed ? `<script type="text/plain" id="first-page">${print("/").firstPage}</script>` : "") +
    '<div id="root"></div>';
  layOutFirstPage();
}
const boot = () => render(<App />, { container: document.getElementById("root")! });
const printedPage = () => document.getElementById("first-page");
const settleAll = () => act(async () => { for (const { finish } of played) await finish(); });

describe("the masthead's entrance on a phone", { timeout: 30_000 }, () => {
  it("plays on the printed page, before the app", () => {
    parsed();
    expect(played.map(({ target }) => target.textContent)).toEqual([..."ALANTAI", ""]);
    expect(played.every(({ target }) => printedPage()!.contains(target))).toBe(true);
  });

  it("plays once: the live cover beneath it simply stands", async () => {
    parsed();
    boot();
    expect(played).toHaveLength(8);
    expect(document.querySelectorAll("#root .cover2__word > div")).toHaveLength(0);
    // Still up, but touches fall through to the live page.
    expect(printedPage()!.inert).toBe(true);
    await settleAll();
    expect(printedPage()).toBeNull();
    expect(document.querySelectorAll("main.single")).toHaveLength(1);
  });

  it("goes along when a thumb scrolls the live cover beneath it", async () => {
    parsed();
    const paper = (page: ParentNode) => page.querySelector(".cover2")!;
    const printed = paper(printedPage()!);
    printed.scrollTop = 30;
    boot();
    const live = paper(document.getElementById("root")!);
    expect(live.scrollTop).toBe(30);
    live.scrollTop = 120;
    live.dispatchEvent(new Event("scroll"));
    expect(printed.isConnected).toBe(true);
    expect(printed.scrollTop).toBe(120);
    await settleAll();
    expect(printed.isConnected).toBe(false);
    expect(live.scrollTop).toBe(120);
  });

  it("gives way at once when it is already over", async () => {
    parsed();
    await settleAll();
    boot();
    expect(printedPage()).toBeNull();
    expect(played).toHaveLength(8);
  });

  it("gives way when the reader turns the page or opens the contents, which happen beneath it", () => {
    parsed();
    boot();
    expect(printedPage()).not.toBeNull();
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(printedPage()).toBeNull();
    cleanup();

    parsed();
    boot();
    act(() => document.querySelector<HTMLButtonElement>("#root .single__toc-open")!.click());
    expect(document.querySelector("#root .single__toc")).not.toBeNull();
    expect(printedPage()).toBeNull();
  });

  it("is left to the live cover when nothing was printed", () => {
    parsed(false);
    render(
      <MemoryRouter>
        <SinglePageView targetSpread={0} />
      </MemoryRouter>,
      { container: document.getElementById("root")! },
    );
    expect(played).toHaveLength(8);
    expect(played.every(({ target }) => document.getElementById("root")!.contains(target))).toBe(true);
  });
});
