/* Turning a swipe into engine events, as pure arithmetic. */

import { COMMIT_THRESHOLD, VELOCITY_BIAS } from "@/magazine/engine";

/** Travel before a drag is a page turn rather than a tap or a scroll. */
export const ENGAGE_PX = 12;
/** Horizontal must beat vertical by this much, or the finger is reading. */
export const ENGAGE_RATIO = 1.2;
/** Fraction of the page's width that spans a whole turn. Short of the full
    width so a thumb can finish the gesture without crossing the screen. */
export const DRAG_SPAN = 0.9;

/** Magnified past this, a finger moves the view across the page. Not 1: a
    pinch let go of can leave a hair of zoom behind. */
export const MAGNIFIED = 1.05;

/** How far the reader has pinched the page open. */
const pinchScale = () => window.visualViewport?.scale ?? 1;

/** The book uses the same test (12px, 1.2×) for the same reason: a diagonal
    swipe belongs to the browser's scroll, not to the paper. On a magnified page
    every swipe does, or reading to the end of a line would turn the page. */
export function shouldEngage(dx: number, dy: number, scale = pinchScale()): boolean {
  return (
    scale < MAGNIFIED &&
    Math.abs(dx) > ENGAGE_PX &&
    Math.abs(dx) > Math.abs(dy) * ENGAGE_RATIO
  );
}

/** Pulling leftward turns toward the back of the issue. */
export function edgeForDelta(dx: number): "fore" | "back" {
  return dx < 0 ? "fore" : "back";
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Pointer position → flip amount. Progress runs 0 (unflipped, lying right)
    to 1 (flipped left), so leftward travel raises it from either start. */
export function dragProgress(
  startProgress: 0 | 1,
  startX: number,
  x: number,
  pageWidth: number,
): number {
  const span = Math.max(1, pageWidth * DRAG_SPAN);
  return clamp01(startProgress + (startX - x) / span);
}

export interface PointerSample {
  x: number;
  t: number;
}

/** Signed pointer speed in px/ms, positive leftward — the unit and sign
    `engine.ts`'s VELOCITY_BIAS (0.4 px/ms) is written in. Sampled over a short
    trailing window so a flick is judged by how it ended, not how it began. */
export function flickVelocity(
  samples: readonly PointerSample[],
  windowMs = 80,
): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1]!;
  /* Oldest sample still inside the window. Searched over everything but the
     last, so a gesture whose final two samples straddle the window still has
     a pair to measure across rather than measuring `last` against itself. */
  const earlier = samples.slice(0, -1);
  const first =
    earlier.find((sample) => last.t - sample.t <= windowMs) ??
    earlier[earlier.length - 1]!;
  const elapsed = last.t - first.t;
  if (elapsed <= 0) return 0;
  return (first.x - last.x) / elapsed;
}

/** Which way a finished swipe turns the page: 1 on, -1 back, 0 not at all. The
    engine's own test for paper in the hand, for a swipe that held none.
    `travel` is in whole turns and, like `velocity`, positive leftward. */
export function turnForSwipe(travel: number, velocity: number): 1 | -1 | 0 {
  const way = travel > 0 ? 1 : -1;
  if (Math.abs(velocity) >= VELOCITY_BIAS) return velocity * way > 0 ? way : 0;
  return Math.abs(travel) > COMMIT_THRESHOLD ? way : 0;
}
