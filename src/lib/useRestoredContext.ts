import { useEffect, useState, type RefObject } from "react";

/** For a canvas outside the book. A sleeping laptop or a reset driver takes a
    canvas's graphics away, and the browser gives them back only to one that
    asked to wait for them, without its shaders or buffers.

    `onLost` runs when the graphics go: a canvas that draws the pointer shows
    the real one again.
    The number returned grows when they are back: an effect that depends on it
    runs again and builds everything anew. */
export function useRestoredContext(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  onLost?: () => void,
): number {
  const [restored, setRestored] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const lost = (event: Event) => {
      event.preventDefault();
      onLost?.();
    };
    const back = () => setRestored((times) => times + 1);
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", back);
    return () => {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", back);
    };
  }, [canvasRef, onLost]);

  return restored;
}
