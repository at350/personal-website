import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { caseStudies, caseStudyPath } from "@/lib/case-studies";
import { projects } from "@/lib/content";
import { CaseStudyPage } from "@/routes/CaseStudyPage";

const nameOf = (id: string) => projects.find((entry) => entry.id === id)!.name;
const [first, second] = caseStudies.map(({ id }) => id) as [string, string];
const root = document.documentElement;

/** The browser's part: it asks for the new page and then plays the move. */
let finish: () => void;
const startViewTransition = vi.fn((update: () => Promise<void>) => {
  const updated = Promise.resolve().then(update);
  const played = new Promise<void>((resolve) => (finish = resolve));
  return { ready: updated, updateCallbackDone: updated, finished: updated.then(() => played) };
});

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
  Object.assign(document, { startViewTransition });
  reduceMotion(false);
  render(
    <MemoryRouter initialEntries={[caseStudyPath(first)]}>
      <Routes>
        <Route path="/projects/:id" element={<CaseStudyPage />} />
      </Routes>
    </MemoryRouter>,
  );
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, "startViewTransition");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  startViewTransition.mockClear();
});

describe("the turn from one case study to the next", () => {
  it("shows the next one, and leaves nothing behind when it has turned", async () => {
    fireEvent.click(next());
    expect(root.dataset.pageMove).toBe("turn");
    await waitFor(() => expect(title()).toBe(nameOf(second)));
    // The move goes on only once the page says it is there.
    await startViewTransition.mock.results[0]!.value.updateCallbackDone;
    finish();
    await waitFor(() => expect(root.dataset.pageMove).toBeUndefined());
    expect(root.style.getPropertyValue("--sheet-clip")).toBe("");
  });

  it("turns one page for a double click", async () => {
    const link = next();
    fireEvent.click(link);
    fireEvent.click(link);
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(title()).toBe(nameOf(second)));
    await startViewTransition.mock.results[0]!.value.updateCallbackDone;
    finish();
    await waitFor(() => expect(root.dataset.pageMove).toBeUndefined());
  });

  it("goes straight there for a reader who asks for less motion", () => {
    reduceMotion(true);
    fireEvent.click(next());
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(title()).toBe(nameOf(second));
  });

  it("goes straight there in a browser that has no such moves", () => {
    Reflect.deleteProperty(document, "startViewTransition");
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
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(title()).toBe(nameOf(first));
  });
});
