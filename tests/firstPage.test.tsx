import { cleanup, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seasonDateline } from "@/lib/season";
import { SPREADS, spreadForRoute } from "@/magazine/folio";
import type { ViewMode } from "@/magazine/viewMode";
import { render as print, staticRoutes, type PrerenderedRoute } from "@/prerender/entry";
import { ReaderView } from "@/routes/ReaderView";
import { WritingPage } from "@/routes/WritingPage";
import { SinglePageView } from "@/single/SinglePageView";
import {
  followReader,
  layOutFirstPage,
  paintPicturesAtOnce,
  resumeReader,
  retireFirstPage,
} from "@/single/firstPage";

/** Printing a route renders the whole issue, so each is printed once. */
const pressed = new Map<string, PrerenderedRoute>();
function press(route: string): PrerenderedRoute {
  const page = pressed.get(route) ?? print(route);
  pressed.set(route, page);
  return page;
}

/** A document as the parser leaves it, with the boot script's answer on it. */
function open(route: string, view: ViewMode = "single") {
  const { firstPage, body } = press(route);
  document.documentElement.dataset.view = view;
  document.body.innerHTML =
    (firstPage && `<script type="text/plain" id="first-page">${firstPage}</script>`) +
    `<div id="root">${body}</div>`;
  layOutFirstPage();
  return document.querySelector<HTMLElement>("div#first-page");
}

const mount = (route: string) =>
  render(
    <MemoryRouter initialEntries={[route]}>
      <SinglePageView targetSpread={spreadForRoute(route)} />
    </MemoryRouter>,
    { container: document.getElementById("root")! },
  );

function visitor({ reduced = false } = {}) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduced-motion") ? reduced : true,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
}

beforeEach(() => {
  visitor();
  history.replaceState(null, "");
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  delete document.documentElement.dataset.view;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const pages = SPREADS.flatMap((d) => (d.route ? [d.route, ...(d.aliases ?? [])] : [])).filter(
  (route) => route !== "/library",
);

/** The tree as a reader could see it. Attribute order, style spelling and
    useId's names are the renderer's business, and the two overflow marks are
    set by an effect and move nothing until they are true. */
function seen(node: Node | null | undefined): string {
  if (!node || node.nodeType === Node.COMMENT_NODE) return "";
  if (!(node instanceof Element)) return node.textContent ?? "";
  const attributes = [...node.attributes]
    .filter((a) => !/^data-overflow-/u.test(a.name))
    .map(
      (a) =>
        `${a.name}=${a.name === "style" ? (node as HTMLElement).style.cssText : a.value.replace(/_[rR]_[^_ ]*_/gu, "id")}`,
    )
    .sort();
  return `<${node.tagName} ${attributes.join(" ")}>${[...node.childNodes].map(seen).join("")}</>`;
}

describe("the printed first page", { timeout: 30_000 }, () => {
  it("is printed for every page of the issue but the wall that measures itself", () => {
    expect(staticRoutes().filter((route) => press(route).firstPage !== "")).toEqual(pages);
    expect(press("/").firstPage.startsWith('<main class="single">')).toBe(true);
    expect(press("/").firstPage.match(/class="single__sheet"/gu)).toHaveLength(1);
  });

  it.each(pages)("is the page the app draws first: %s", (route) => {
    visitor({ reduced: true });
    const printed = open(route)!;
    const { container } = mount(route);
    for (const part of [
      ".single__chrome--top",
      '.single__sheet[data-role="under"]',
      ".single__chrome--bottom",
      "[role=status]",
    ]) {
      expect(seen(printed.querySelector(part)), part).not.toBe("");
      expect(seen(printed.querySelector(part)), part).toBe(seen(container.querySelector(part)));
    }
  });

  it("reads its dateline from the visitor's clock", () => {
    vi.useFakeTimers();
    for (let month = 0; month < 12; month += 1) {
      const now = new Date(2031, month, 15, 12);
      vi.setSystemTime(now);
      expect(open("/")!.querySelector(".cover2__issue > :last-child")!.textContent).toBe(
        seasonDateline(now),
      );
    }
  });

  it("never lets a frame go out without a picture it has", () => {
    const printed = Array.from(open("/projects")!.querySelectorAll("img"));
    expect(printed.length).toBeGreaterThan(0);
    expect(printed.map((picture) => picture.decoding)).toEqual(printed.map(() => "sync"));

    // The app's own copy: only what has arrived, since the rest cannot blink.
    const page = document.createElement("div");
    page.innerHTML = '<img id="here" decoding="async" /><img id="coming" decoding="async" />';
    const [here, coming] = Array.from(page.querySelectorAll("img")) as [
      HTMLImageElement,
      HTMLImageElement,
    ];
    Object.defineProperty(here, "complete", { value: true });
    Object.defineProperty(coming, "complete", { value: false });
    paintPicturesAtOnce(page);
    expect(here.decoding).toBe("sync");
    expect(coming.decoding).not.toBe("sync");
  });

  it("stays inert for the book and the reader, and for a spread the URL does not name", () => {
    expect(open("/", "book")).toBeNull();
    expect(open("/", "reader")).toBeNull();
    expect(document.querySelector("script#first-page")).not.toBeNull();
    history.replaceState({ usr: { bookSpread: 5 } }, "");
    expect(open("/projects")).toBeNull();
    history.replaceState({ usr: { face: 8 } }, "");
    expect(open("/projects")).toBeNull();
    history.replaceState({ usr: null, key: "a", idx: 0 }, "");
    expect(open("/projects")).not.toBeNull();
  });

  it("is taken away unread when another view opened after all", () => {
    for (const view of ["book", "single"] as const) {
      open("/about", view);
      document.getElementById("root")!.innerHTML = "<main class='reader'></main>";
      expect(document.getElementById("first-page")).not.toBeNull();
      retireFirstPage();
      expect(document.getElementById("first-page")).toBeNull();
    }
  });

  it("leaves one page behind, scrolled to where the reader had got to", () => {
    const printed = open("/resume")!;
    mount("/resume");
    printed.querySelector(".single__sheet-front > :first-child")!.scrollTop = 240;
    retireFirstPage();
    expect(document.getElementById("first-page")).toBeNull();
    expect(document.querySelectorAll("main.single")).toHaveLength(1);
    expect(
      document.querySelector(".single__sheet[data-role=under] .single__sheet-front > :first-child")!
        .scrollTop,
    ).toBe(240);
  });

  it("hands over the link the keyboard had got to", () => {
    const printed = open("/contents")!;
    const link = Array.from(printed.querySelectorAll<HTMLElement>("a[href]")).at(-1)!;
    link.focus();
    mount("/contents");
    expect(document.activeElement).toBe(link);
    retireFirstPage();
    const focused = document.activeElement!;
    expect(document.getElementById("root")!.contains(focused)).toBe(true);
    expect(focused.getAttribute("href")).toBe(link.getAttribute("href"));
    expect(focused.textContent).toBe(link.textContent);
  });

  it("fades a long page out behind its folio, and hands the fades over as they stand", () => {
    const FRONT = ".single__sheet[data-role=under] > .single__sheet-front";
    const long = { clientHeight: { value: 600 }, scrollHeight: { value: 1400 } };
    const read = open("/resume")!.querySelector<HTMLElement>(FRONT)!;
    Object.defineProperties(read.firstElementChild!, long);
    mount("/resume");
    const live = document.querySelector<HTMLElement>(`#root ${FRONT}`)!;
    Object.defineProperties(live.firstElementChild!, long);

    const scrollTo = (front: HTMLElement, depth: number) => {
      front.firstElementChild!.scrollTop = depth;
      front.firstElementChild!.dispatchEvent(new Event("scroll"));
    };
    scrollTo(live, 0);
    scrollTo(read, 800);
    expect({ ...live.dataset }).toEqual({ overflowTop: "false", overflowBottom: "true" });
    const finish = vi.fn();
    live.querySelectorAll(".single__fade").forEach((fade) => {
      fade.getAnimations = () => [{ finish } as unknown as Animation];
    });
    retireFirstPage();
    expect({ ...live.dataset }).toEqual({ overflowTop: "true", overflowBottom: "false" });
    expect(finish).toHaveBeenCalledTimes(2);
  });
});

describe("the pages left up until the app draws them", { timeout: 30_000 }, () => {
  const stand = (route: string) => {
    document.body.innerHTML = `<div id="root">${press(route).body}</div>`;
    return document.querySelector(".prerender")!;
  };
  beforeEach(() => visitor({ reduced: true }));

  it("are the articles, and the stack where it opens at the top", () => {
    const still = Object.fromEntries(
      staticRoutes().map((route) => [route, stand(route).getAttribute("data-still")]),
    );
    for (const [route, mark] of Object.entries(still)) {
      const expected = /^\/(writing|projects)\//.test(route)
        ? "article"
        : ({ "/": "cover", "/reader": "reader" }[route] ?? null);
      expect(mark, route).toBe(expected);
    }
  });

  it.each(["/", "/reader"])("print the stack the app draws, mode buttons aside: %s", (route) => {
    const stack = stand(route);
    const live = document.body.appendChild(document.createElement("div"));
    render(
      <MemoryRouter initialEntries={[route]}>
        <ReaderView canOpenBook={false} onOpenBook={() => {}} onOpenPages={() => {}} />
      </MemoryRouter>,
      { container: live },
    );
    live.querySelector(".reader__modes")!.remove();
    // Lazy in print, so the hidden copy fetches nothing.
    for (const tree of [stack, live]) {
      tree.querySelectorAll("img").forEach((image) => image.removeAttribute("loading"));
    }
    expect(seen(stack.querySelector(".reader"))).toBe(seen(live.querySelector(".reader")));
  });

  it("go by the visitor's clock, not the build's", async () => {
    vi.useFakeTimers();
    for (const route of ["/", "/reader"]) {
      const stack = stand(route);
      vi.setSystemTime(new Date(2031, 3, 2, 12));
      vi.resetModules();
      await import("@/prerender/stackClock.inline");
      expect(stack.querySelector(".cover2__issue > :last-child")!.textContent).toBe("SPRING 2031");
      expect(stack.querySelector(".back2__issue")!.textContent).toBe("ISSUE 01 / 2031");
      expect(stack.querySelector(".reader__foot")!.textContent).toBe("ALAN TAI / ISSUE 01 / 2031");
      expect(press(route).standsIn).toBe(true);
    }
    expect(press("/about").standsIn).toBe(false);
  });

  it.each(["/reader", "/writing/why-a-magazine"])(
    "keep the reader's place when the app draws over them: %s",
    (route) => {
      const stack = stand(route);
      const root = document.getElementById("root")!;
      // As WebKit does: once the page is gone, so is the place in it.
      let depth = 0;
      vi.spyOn(window, "scrollY", "get").mockImplementation(() => (stack.isConnected ? depth : 0));
      const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});

      followReader();
      depth = 3000;
      window.dispatchEvent(new Event("scroll"));
      const link = Array.from(stack.querySelectorAll<HTMLElement>("a[href]")).at(-1)!;
      link.focus();
      // As Chrome does: a link taken away while it has the focus loses it first.
      const written = Object.getOwnPropertyDescriptor(Node.prototype, "textContent")!;
      const left = vi.fn();
      window.addEventListener("focusout", left, { once: true });
      Object.defineProperty(root, "textContent", {
        configurable: true,
        get: written.get,
        set(text: string) {
          link.blur();
          written.set!.call(root, text);
        },
      });

      render(
        <MemoryRouter initialEntries={[route]}>
          <Routes>
            <Route path="/writing/:slug" element={<WritingPage />} />
            <Route
              path="*"
              element={<ReaderView canOpenBook={false} onOpenBook={() => {}} onOpenPages={() => {}} />}
            />
          </Routes>
        </MemoryRouter>,
        { container: root },
      );
      expect(stack.isConnected).toBe(false);
      expect(left).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(document.body);
      resumeReader();
      expect(scrollTo.mock.calls).toEqual([[{ top: 3000, behavior: "instant" }]]);
      expect(root.contains(document.activeElement)).toBe(true);
      expect(document.activeElement!.getAttribute("href")).toBe(link.getAttribute("href"));

      // Once: from here on the reader goes where they like.
      resumeReader();
      window.dispatchEvent(new Event("scroll"));
      expect(scrollTo).toHaveBeenCalledTimes(1);
    },
  );

  it("lets go of a link the reader has left", async () => {
    const stack = stand("/reader");
    followReader();
    const link = Array.from(stack.querySelectorAll<HTMLElement>("a[href]")).at(-1)!;
    link.focus();
    link.blur();
    await Promise.resolve();
    const again = vi.spyOn(HTMLElement.prototype, "focus");
    resumeReader();
    expect(again).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });

  it("print the article the app draws", () => {
    const route = "/writing/why-a-magazine";
    const stack = stand(route);
    const live = document.body.appendChild(document.createElement("div"));
    render(
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route path="/writing/:slug" element={<WritingPage />} />
        </Routes>
      </MemoryRouter>,
      { container: live },
    );
    expect(seen(stack.querySelector(".reading"))).not.toBe("");
    expect(seen(stack.querySelector(".reading"))).toBe(seen(live.querySelector(".reading")));
  });
});
