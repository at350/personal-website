import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { caseStudies, caseStudyPath } from "@/lib/case-studies";
import { projects } from "@/lib/content";
import { leafStrips } from "@/lib/leaf";
import { CaseStudyPage } from "@/routes/CaseStudyPage";

const nameOf = (id: string) => projects.find((entry) => entry.id === id)!.name;
const [first, second] = caseStudies.map(({ id }) => id) as [string, string];

/** The browser's part: it plays the motion, and says when that is done. */
let finish: () => void;
const animate = vi.fn();

const reduceMotion = (reduced: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduced && query.includes("prefers-reduced-motion"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const next = () => screen.getByRole("link", { name: /^Next/ });

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const played = new Promise<void>((resolve) => (finish = resolve));
  Object.assign(Element.prototype, {
    animate,
    getAnimations: () => [{ finished: played }],
  });
  // jsdom lays nothing out.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 390, 600));
  reduceMotion(false);
  const container = document.body.appendChild(document.createElement("div"));
  container.id = "root";
  render(
    <MemoryRouter initialEntries={[caseStudyPath(first)]}>
      <Routes>
        <Route path="/projects/:id" element={<CaseStudyPage />} />
      </Routes>
    </MemoryRouter>,
    { container },
  );
});

afterEach(() => {
  cleanup();
  document.getElementById("root")?.remove();
  Reflect.deleteProperty(Element.prototype, "animate");
  Reflect.deleteProperty(Element.prototype, "getAnimations");
  document.querySelector(".leaf")?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  animate.mockClear();
});

describe("the turn from one case study to the next", () => {
  it("lays a copy of the sheet over the next one, and clears it away when it has turned", async () => {
    fireEvent.click(next());
    const leaf = document.querySelector(".leaf")!;
    expect(leaf.getAttribute("aria-hidden")).toBe("true");
    expect(leaf.querySelector(".case__title")!.textContent).toBe(nameOf(first));
    await waitFor(() => expect(title()).toBe(nameOf(second)));
    await waitFor(() => expect(animate).toHaveBeenCalled());
    finish();
    await waitFor(() => expect(document.querySelector(".leaf")).toBeNull());
  });

  it("turns one page for a double click", async () => {
    const link = next();
    fireEvent.click(link);
    fireEvent.click(link);
    expect(document.querySelectorAll(".leaf")).toHaveLength(1);
    await waitFor(() => expect(title()).toBe(nameOf(second)));
    finish();
    await waitFor(() => expect(document.querySelector(".leaf")).toBeNull());
  });

  it("goes straight there for a reader who asks for less motion", () => {
    reduceMotion(true);
    fireEvent.click(next());
    expect(document.querySelector(".leaf")).toBeNull();
    expect(title()).toBe(nameOf(second));
  });

  it("goes straight there in a browser that cannot play it", () => {
    Reflect.deleteProperty(Element.prototype, "animate");
    fireEvent.click(next());
    expect(title()).toBe(nameOf(second));
  });

  it("leaves a click for a new tab to the browser", () => {
    const seen = vi.fn((event: Event) => {
      expect(event.defaultPrevented).toBe(false);
      event.preventDefault();
    });
    window.addEventListener("click", seen, { once: true });
    fireEvent.click(next(), { metaKey: true });
    expect(seen).toHaveBeenCalled();
    expect(document.querySelector(".leaf")).toBeNull();
    expect(title()).toBe(nameOf(first));
  });
});

describe("the curve of the sheet", () => {
  const widths = Array.from({ length: 20 }, () => 24);
  const over = (progress: number) => leafStrips(progress, widths).map((strip) => strip.over);

  it("lies flat on the right before the turn, and flat on the left after it", () => {
    expect(new Set(over(0))).toEqual(new Set([0]));
    expect(new Set(over(1))).toEqual(new Set([180]));
  });

  it("bends, with the free edge ahead, and never goes through the desk", () => {
    for (const progress of [0.2, 0.4, 0.6, 0.8]) {
      const strips = leafStrips(progress, widths);
      const angles = strips.map((strip) => strip.over);
      expect(angles).toEqual([...angles].sort((a, b) => a - b));
      expect(angles.at(-1)! - angles[0]!).toBeGreaterThan(20);
      expect(Math.min(...strips.map(({ z }) => z))).toBeGreaterThanOrEqual(0);
    }
  });

  it("stays one sheet: each strip starts where the last one ends", () => {
    const strips = leafStrips(0.45, widths);
    strips.slice(1).forEach(({ x, z }, index) => {
      const before = strips[index]!;
      expect(Math.hypot(x - before.x, z - before.z)).toBeCloseTo(24, 6);
    });
  });
});
