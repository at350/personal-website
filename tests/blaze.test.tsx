import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { Blaze } from "@/components/canvasui/Blaze";

/** Enough WebGL to start: without it Blaze gives up on the canvas by itself. */
const loseContext = vi.fn();
const fakeGl = (canvas: HTMLCanvasElement) =>
  new Proxy(
    {},
    {
      get: (_, name) => {
        if (name === "canvas") return canvas;
        if (name === "getExtension") return () => ({ loseContext });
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
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
      this: HTMLCanvasElement,
      kind: string,
    ) {
      return kind === "2d" ? { drawElementImage: () => {} } : fakeGl(this);
    } as never);
    loseContext.mockClear();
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

  it("gives its graphics back when it leaves, and not when it only starts again", () => {
    const blaze = (
      <StrictMode>
        <Blaze>words</Blaze>
      </StrictMode>
    );
    const { unmount } = render(blaze);
    expect(loseContext).not.toHaveBeenCalled();
    unmount();
    expect(loseContext).toHaveBeenCalled();
  });

  it("builds the fire again when the graphics come back", () => {
    const { container } = render(<Blaze>{null}</Blaze>);
    const output = [...container.querySelectorAll("canvas")].at(-1)!;
    const built = () =>
      vi.mocked(HTMLCanvasElement.prototype.getContext).mock.calls.filter(
        ([kind]) => kind === "webgl2",
      ).length;
    expect(built()).toBe(1);

    const lost = new Event("webglcontextlost", { cancelable: true });
    act(() => void output.dispatchEvent(lost));
    expect(lost.defaultPrevented).toBe(true);
    act(() => void output.dispatchEvent(new Event("webglcontextrestored")));
    expect(built()).toBe(2);
  });
});
