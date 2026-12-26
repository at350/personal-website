import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReaderView } from "@/routes/ReaderView";

function stubMatchMedia() {
  vi.stubGlobal(
    "matchMedia",
    (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  );
}

beforeEach(() => stubMatchMedia());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the stacked reader", () => {
  it("can return to the page-turning reader on a phone", () => {
    const onOpenPages = vi.fn();
    render(
      <MemoryRouter>
        <ReaderView
          canOpenBook={false}
          onOpenBook={() => undefined}
          onOpenPages={onOpenPages}
        />
      </MemoryRouter>,
    );

    screen.getByRole("button", { name: "read as pages" }).click();
    expect(onOpenPages).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "open as book" })).toBeNull();
  });

  describe("the place on the page", () => {
    const scrollTo = vi.fn();
    const scrollIntoView = vi.fn();
    const open = (path = "/projects") =>
      render(
        <MemoryRouter initialEntries={[path]}>
          <ReaderView canOpenBook={false} onOpenBook={() => undefined} />
        </MemoryRouter>,
      );
    const scrolledTo = (depth: number) => vi.stubGlobal("scrollY", depth);

    beforeEach(() => {
      vi.stubGlobal("scrollTo", scrollTo.mockClear());
      Element.prototype.scrollIntoView = scrollIntoView.mockClear();
      scrolledTo(0);
      history.replaceState({ key: "a", idx: 2 }, "");
    });
    afterEach(() => {
      vi.useRealTimers();
      history.replaceState(null, "");
    });

    it("opens a new visit at its spread", () => {
      open();
      expect(scrollIntoView).toHaveBeenCalledOnce();
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it("notes where the reader rests, beside what the router keeps, and returns there", () => {
      vi.useFakeTimers();
      const { unmount } = open();
      scrolledTo(900);
      window.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime(250);
      expect(history.state).toEqual({ key: "a", idx: 2, place: 900 });
      unmount();

      scrolledTo(0);
      scrollIntoView.mockClear();
      open();
      expect(scrollTo).toHaveBeenCalledWith({ top: 900, behavior: "instant" });
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("notes a page left while it was still moving, and none after that", () => {
      vi.useFakeTimers();
      const { unmount } = open();
      scrolledTo(400);
      window.dispatchEvent(new Event("scroll"));
      window.dispatchEvent(new Event("pagehide"));
      expect(history.state.place).toBe(400);

      scrolledTo(700);
      window.dispatchEvent(new Event("scroll"));
      unmount();
      vi.advanceTimersByTime(250);
      expect(history.state.place).toBe(400);
    });

    it.each(["beforeunload", "pagehide"])("notes the last scroll at %s, reported or not", (leaving) => {
      open();
      scrolledTo(3000);
      window.dispatchEvent(new Event(leaving));
      expect(history.state).toEqual({ key: "a", idx: 2, place: 3000 });
    });

    it("leaves a reader alone whom the browser has put back", () => {
      history.replaceState({ place: 900 }, "");
      scrolledTo(1500);
      open();
      expect(scrollTo).not.toHaveBeenCalled();
      expect(scrollIntoView).not.toHaveBeenCalled();
    });
  });
});
