import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Blaze } from "@/components/canvasui/Blaze";

/** Enough WebGL to start: without it Blaze gives up on the canvas by itself. */
const fakeGl = () =>
  new Proxy(
    {},
    {
      get: (_, name) => {
        if (name === "isContextLost") return () => false;
        if (name === "getProgramParameter") return () => 0;
        return () => ({});
      },
    },
  );

/* Chrome 159 ships HTML-in-canvas. Blaze clips itself to the width of the
   content it wraps, and an empty wrapper inside the canvas measures zero. */
describe("Blaze where the browser can draw HTML into a canvas", () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((
      kind: string,
    ) => (kind === "2d" ? { drawElementImage: () => {} } : fakeGl())) as never);
    class Observer {
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", Observer);
    vi.stubGlobal("IntersectionObserver", Observer);
    vi.stubGlobal("requestAnimationFrame", () => 0);
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    Object.defineProperty(HTMLCanvasElement.prototype, "requestPaint", {
      configurable: true,
      value: () => {},
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (HTMLCanvasElement.prototype as { requestPaint?: unknown }).requestPaint;
  });

  it("keeps an empty wrapper out of the canvas, where it would have no width", () => {
    const { container } = render(<Blaze>{null}</Blaze>);
    expect(container.querySelector("canvas > div")).toBeNull();
    expect(container.querySelector("div > div > div")).not.toBeNull();
  });

  it("still captures content when it has some", () => {
    const { container } = render(<Blaze>words</Blaze>);
    expect(container.querySelector("canvas > div")?.textContent).toBe("words");
  });
});
