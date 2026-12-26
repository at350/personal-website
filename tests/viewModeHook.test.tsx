import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useViewportMode } from "@/magazine/useViewportMode";
import { HOVER_NONE, POINTER_COARSE, REDUCED_MOTION, STORAGE_KEY, currentViewMode } from "@/magazine/viewMode";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("a browser that turns out not to be able to show the book", () => {
  it("goes on in the reader for the visit, and is not offered the book again", async () => {
    vi.resetModules();
    const { refuseBook, useViewportMode: useMode } = await import("@/magazine/useViewportMode");
    const stored = vi.fn();
    vi.stubGlobal("localStorage", { getItem: () => "book", setItem: stored, removeItem: stored });
    vi.stubGlobal("matchMedia", () => ({
      matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    const here = renderHook(() => useMode());
    expect(here.result.current).toMatchObject({ mode: "book", canOpenBook: true });
    act(refuseBook);
    expect(here.result.current).toMatchObject({ mode: "reader", canOpenBook: false });
    // The one-page view needs nothing the book does.
    act(() => here.result.current.setPreference("single"));
    expect(here.result.current.mode).toBe("single");
    stored.mockClear();
    act(refuseBook);
    expect(renderHook(() => useMode()).result.current.canOpenBook).toBe(false);
    expect(stored).not.toHaveBeenCalled();
  });
});

describe("a view chosen where the browser stores nothing", () => {
  it("holds from one route to the next, until a choice can be stored", async () => {
    vi.resetModules();
    const { useViewportMode: useMode } = await import("@/magazine/useViewportMode");
    const refuse = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === REDUCED_MOTION, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    // Each route mounts the hook for itself.
    const open = () => renderHook(() => useMode()).result;
    const first = open();
    expect(first.current.mode).toBe("reader");
    act(() => first.current.setPreference("single"));
    expect(first.current.mode).toBe("single");
    expect(open().current.mode).toBe("single");
    act(() => first.current.setPreference(null));
    expect(open().current.mode).toBe("reader");

    act(() => first.current.setPreference("single"));
    let stored: string | null = null;
    vi.stubGlobal("localStorage", {
      getItem: () => stored,
      setItem: (_: string, mode: string) => { stored = mode; },
    });
    act(() => first.current.setPreference("reader"));
    stored = "book";
    expect(open().current.mode).toBe("book");
  });
});

describe("the view the app opens on", { timeout: 30_000 }, () => {
  it("is the one currentViewMode names, for every visitor", () => {
    const width = Object.getOwnPropertyDescriptor(window, "innerWidth")!;
    for (const stored of [null, "book", "single", "reader", "nonsense"])
      for (const reduced of [false, true])
        for (const hoverNone of [false, true])
          for (const coarse of [false, true])
            for (const innerWidth of [390, 699, 700, 899, 900, 1440]) {
              vi.stubGlobal("localStorage", {
                getItem: (key: string) => (key === STORAGE_KEY ? stored : null),
              });
              const answers: Record<string, boolean> = { [REDUCED_MOTION]: reduced, [HOVER_NONE]: hoverNone, [POINTER_COARSE]: coarse };
              vi.stubGlobal("matchMedia", (query: string) => ({
                matches: answers[query], addEventListener: vi.fn(), removeEventListener: vi.fn(),
              }));
              Object.defineProperty(window, "innerWidth", { configurable: true, value: innerWidth });
              const { result, unmount } = renderHook(() => useViewportMode());
              expect(result.current.mode).toBe(currentViewMode());
              unmount();
            }
    Object.defineProperty(window, "innerWidth", width);
  });
});
