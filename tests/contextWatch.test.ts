import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RESTORE_TIMEOUT, watchContext } from "@/book3d/contextWatch";

const setHidden = (hidden: boolean) => {
  Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
  document.dispatchEvent(new Event("visibilitychange"));
};

describe("losing the graphics", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(document, "hidden");
  });

  const watched = () => {
    const canvas = document.createElement("canvas");
    const onGone = vi.fn();
    const stop = watchContext(canvas, onGone);
    return { canvas, onGone, stop };
  };

  it("gives up on the book when they do not come back", () => {
    const { canvas, onGone, stop } = watched();
    canvas.dispatchEvent(new Event("webglcontextlost"));
    vi.advanceTimersByTime(RESTORE_TIMEOUT - 1);
    expect(onGone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onGone).toHaveBeenCalledTimes(1);
    stop();
  });

  it("keeps the book when they do", () => {
    const { canvas, onGone, stop } = watched();
    canvas.dispatchEvent(new Event("webglcontextlost"));
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    vi.advanceTimersByTime(RESTORE_TIMEOUT * 2);
    expect(onGone).not.toHaveBeenCalled();
    stop();
  });

  it("waits for a hidden page to be shown before it counts", () => {
    const { canvas, onGone, stop } = watched();
    setHidden(true);
    canvas.dispatchEvent(new Event("webglcontextlost"));
    vi.advanceTimersByTime(RESTORE_TIMEOUT * 10);
    expect(onGone).not.toHaveBeenCalled();
    setHidden(false);
    vi.advanceTimersByTime(RESTORE_TIMEOUT);
    expect(onGone).toHaveBeenCalledTimes(1);
    stop();
  });

  it("does not take the stage coming down for a loss", () => {
    const { canvas, onGone, stop } = watched();
    stop();
    canvas.dispatchEvent(new Event("webglcontextlost"));
    vi.advanceTimersByTime(RESTORE_TIMEOUT);
    expect(onGone).not.toHaveBeenCalled();
  });
});
