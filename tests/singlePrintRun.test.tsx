import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";

const entrance = vi.hoisted(() => ({ play: vi.fn(() => () => undefined) }));
vi.mock("@/lib/coverEntrance", () => ({ playCoverEntrance: entrance.play }));
vi.mock("@/lib/motion", () => ({ motionOK: () => true }));

import { FACES, faceForSpread } from "@/magazine/folio";
import { SinglePageView } from "@/single/SinglePageView";

const PAGE = ":scope > .single__sheet-front > *:not([data-paper-overlay])";
const sheetsOf = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLElement>(".single__sheet"),
];
const printedOf = (container: HTMLElement) =>
  sheetsOf(container).flatMap((sheet, i) => (sheet.querySelector(PAGE) ? [i] : []));

/** jsdom never loads an image, so stand in for the network. */
function landImages(container: HTMLElement) {
  act(() => {
    for (const image of container.querySelectorAll("img")) {
      Object.defineProperty(image, "complete", { value: true, configurable: true });
      image.dispatchEvent(new Event("load"));
    }
  });
}

function renderIssue(targetSpread = 0) {
  return render(
    <MemoryRouter>
      <SinglePageView targetSpread={targetSpread} />
    </MemoryRouter>,
  );
}
const key = (name: string) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: true,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the print run", () => {
  it("prints only the opening page in the first commit", () => {
    const { container } = renderIssue();
    expect(sheetsOf(container)).toHaveLength(FACES.length);
    expect(printedOf(container)).toEqual([0]);
    expect(container.querySelectorAll("img")).toHaveLength(1);
  });

  it("holds the neighbours until the page on screen has its images", () => {
    const { container } = renderIssue();
    act(() => vi.advanceTimersByTime(1000));
    expect(printedOf(container)).toEqual([0]);
    landImages(container);
    act(() => vi.advanceTimersByTime(100));
    expect(printedOf(container)).toEqual([0, 1]);
  });

  it("does not let a stalled image hold the issue back", () => {
    const { container } = renderIssue();
    act(() => vi.advanceTimersByTime(2500));
    act(() => vi.advanceTimersByTime(100));
    expect(printedOf(container)).toEqual([0, 1]);
  });

  it("stops three pages out until the reader turns one", () => {
    const { container } = renderIssue();
    for (let ring = 0; ring < 8; ring += 1) {
      landImages(container);
      act(() => vi.advanceTimersByTime(60));
    }
    expect(printedOf(container)).toEqual([0, 1, 2, 3]);
  });

  it("keeps to one page ahead of a reader who saves data", () => {
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
    try {
      const { container } = renderIssue();
      const wait = () => {
        for (let ring = 0; ring < 8; ring += 1) {
          landImages(container);
          act(() => vi.advanceTimersByTime(60));
        }
      };
      wait();
      expect(printedOf(container)).toEqual([0, 1]);
      key("ArrowRight");
      wait();
      expect(printedOf(container)).toEqual([0, 1, 2]);
    } finally {
      Reflect.deleteProperty(navigator, "connection");
    }
  });

  it("prints outward from a deep link and ends with every page, for good", () => {
    const { container } = renderIssue(6);
    expect(printedOf(container)).toEqual([faceForSpread(6)]);
    key("ArrowRight");
    const start = faceForSpread(6) + 1;
    // The page turned from and the one turned to are both down already.
    for (let ring = 1; ring < FACES.length; ring += 1) {
      landImages(container);
      act(() => vi.advanceTimersByTime(60));
      const printed = printedOf(container);
      expect(Math.min(...printed)).toBe(Math.max(0, start - ring));
      expect(Math.max(...printed)).toBe(Math.min(FACES.length - 1, start + ring));
    }
    expect(printedOf(container)).toHaveLength(FACES.length);
    // Nineteen commits of the whole issue: slow in jsdom on a busy machine.
  }, 30_000);

  it("prints a page in the commit that shows it when the reader outruns the press", () => {
    const { container } = renderIssue();
    key("ArrowRight");
    expect(printedOf(container)).toContain(1);
  });

  it("prints a jump's destination while it is still hidden, so it lands settled", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: !query.includes("reduced-motion"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const { container } = renderIssue();
    key("End");
    const last = sheetsOf(container).at(-1)!;
    expect(last.dataset.role).toBe("idle");
    expect(last.querySelector(PAGE)).not.toBeNull();
    act(() => vi.advanceTimersByTime(260));
    expect(last.dataset.role).toBe("under");
  });

  it("never plays the masthead on a cover the reader turned back to", () => {
    const { container } = renderIssue(1);
    expect(printedOf(container)).toEqual([1]);
    key("ArrowLeft");
    act(() => vi.advanceTimersByTime(3000));
    expect(printedOf(container)).toContain(0);
    expect(entrance.play).not.toHaveBeenCalled();
  });

  it("reads the overflow of a page printed late", () => {
    const { container } = renderIssue();
    expect(sheetsOf(container)[1]!.querySelector<HTMLElement>(".single__sheet-front")!.dataset.overflowBottom).toBeUndefined();
    landImages(container);
    act(() => vi.advanceTimersByTime(100));
    expect(sheetsOf(container)[1]!.querySelector<HTMLElement>(".single__sheet-front")!.dataset.overflowBottom).toBe("false");
  });
});
