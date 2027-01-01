import { StrictMode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IgniteFire } from "@/ignite/IgniteFire";

const loseContext = vi.fn();
const drawArrays = vi.fn();
let context: unknown;

/** Enough WebGL to start: without it the fire gives up on the canvas. */
const fakeGl = (canvas: HTMLCanvasElement) =>
  new Proxy(
    {},
    {
      get: (_, name) => {
        if (name === "canvas") return canvas;
        if (name === "drawArrays") return drawArrays;
        if (name === "getExtension") return () => ({ loseContext });
        if (name === "isContextLost") return () => false;
        return () => ({});
      },
    },
  );

let frames: FrameRequestCallback[];
let resize: () => void;
let lessMotion: { matches: boolean; change: () => void };
const nextFrame = (now: number) => frames.splice(0).forEach((frame) => frame(now));

describe("the fire behind Ignite", () => {
  beforeEach(() => {
    loseContext.mockClear();
    drawArrays.mockClear();
    frames = [];
    resize = () => {};
    lessMotion = { matches: false, change: () => {} };
    context = undefined;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return context === undefined ? fakeGl(this) : context;
    } as never);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal("cancelAnimationFrame", () => {
      frames = [];
    });
    vi.stubGlobal("matchMedia", () => ({
      get matches() {
        return lessMotion.matches;
      },
      addEventListener: (_: string, change: () => void) => {
        lessMotion.change = change;
      },
      removeEventListener() {},
    }));
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("burns on, and stops when it leaves", () => {
    const { unmount } = render(<IgniteFire />);
    nextFrame(16);
    nextFrame(32);
    expect(drawArrays).toHaveBeenCalledTimes(4); // two passes a frame
    expect(frames).toHaveLength(1);
    unmount();
    expect(frames).toHaveLength(0);
  });

  it("is one still picture for a reader who wants less motion", () => {
    lessMotion.matches = true;
    render(<IgniteFire />);
    nextFrame(16);
    expect(drawArrays).toHaveBeenCalledTimes(2);
    expect(frames).toHaveLength(0);

    // The setting can change while it burns.
    lessMotion.matches = false;
    lessMotion.change();
    nextFrame(32);
    expect(frames).toHaveLength(1);
  });

  it("fills the canvas again in the step that resized it", () => {
    render(<IgniteFire />);
    resize();
    expect(drawArrays).toHaveBeenCalledTimes(2);
  });

  it("leaves the canvas empty where there is no WebGL", () => {
    context = null;
    const { container } = render(<IgniteFire />);
    expect(container.querySelector("canvas")).not.toBeNull();
    expect(frames).toHaveLength(0);
  });

  it("gives its graphics back when it leaves, and not when it only starts again", () => {
    const { unmount } = render(
      <StrictMode>
        <IgniteFire />
      </StrictMode>,
    );
    expect(loseContext).not.toHaveBeenCalled();
    unmount();
    expect(loseContext).toHaveBeenCalled();
  });

  it("is lit again when the graphics come back", () => {
    const { container } = render(<IgniteFire />);
    const canvas = container.querySelector("canvas")!;
    const lit = vi.mocked(HTMLCanvasElement.prototype.getContext);
    expect(lit).toHaveBeenCalledTimes(1);

    const lost = new Event("webglcontextlost", { cancelable: true });
    act(() => void canvas.dispatchEvent(lost));
    expect(lost.defaultPrevented).toBe(true);
    act(() => void canvas.dispatchEvent(new Event("webglcontextrestored")));
    expect(lit).toHaveBeenCalledTimes(2);
  });
});
