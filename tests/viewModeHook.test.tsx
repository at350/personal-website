import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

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
