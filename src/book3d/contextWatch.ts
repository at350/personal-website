/** How long the browser has to give the graphics back. A sleeping laptop or a
    reset driver takes a moment, and three.js picks the book up again. */
export const RESTORE_TIMEOUT = 4000;

/** Calls `onGone` when the canvas loses its graphics for good. Returns the way
    to stop listening: R3F drops the context itself when it takes a stage down,
    and that is not a loss. */
export function watchContext(canvas: EventTarget, onGone: () => void): () => void {
  let timer: number | undefined;
  const wait = () => {
    window.clearTimeout(timer);
    // A page nobody is looking at gets its graphics back when it is shown.
    if (document.hidden) return;
    timer = window.setTimeout(onGone, RESTORE_TIMEOUT);
  };
  let lost = false;
  const onLost = () => {
    lost = true;
    wait();
  };
  const onRestored = () => {
    lost = false;
    window.clearTimeout(timer);
  };
  const onVisibility = () => {
    if (lost) wait();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    window.clearTimeout(timer);
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
