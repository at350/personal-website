/* Whether the reader tapped the air: a press that ended about where it began.
   It is told from the pointer's own events, not from what each frame finds. A
   trackpad presses and lets go within one frame, which a frame never sees, and
   a finger is off the glass by the time a frame hears that it let go. */
import { useCallback, useEffect, useRef } from "react";
import { DRIFT_TAP_SLOP } from "./driftTuning";
import type { DriftPointerState } from "./types";

/** Asked once a frame: whether a tap has ended since it was last asked. */
export function useDriftTap(pointer: DriftPointerState): () => boolean {
  const tapped = useRef(false);

  useEffect(() => {
    let press: { x: number; y: number; travel: number } | null = null;
    const follow = (event: PointerEvent) => {
      if (!press) return;
      press.travel = Math.max(
        press.travel,
        Math.hypot(event.clientX - press.x, event.clientY - press.y),
      );
    };
    const onDown = (event: PointerEvent) => {
      press = { x: event.clientX, y: event.clientY, travel: 0 };
    };
    const onUp = (event: PointerEvent) => {
      follow(event);
      // The stage lets go of `pointer` on the window, after this, so here it
      // still says whether the press began on the air and was not called off.
      if (press && press.travel <= DRIFT_TAP_SLOP && pointer.pressed && pointer.inside) {
        tapped.current = true;
      }
      press = null;
    };
    const listening = new AbortController();
    const options = { passive: true, signal: listening.signal };
    document.addEventListener("pointerdown", onDown, options);
    document.addEventListener("pointermove", follow, options);
    document.addEventListener("pointerup", onUp, options);
    return () => listening.abort();
  }, [pointer]);

  return useCallback(() => {
    const answer = tapped.current;
    tapped.current = false;
    return answer;
  }, []);
}
