/* What moves a turning leaf: a spring after the hand while it is held, and a
   spring to the far side, or back, once it is let go. */

import type { BookMotion } from "./bookMotion";
import {
  SETTLE_PROGRESS_TOLERANCE,
  SETTLE_VELOCITY_TOLERANCE,
  settleComplete,
} from "./settle";

/** Automatic turns stay brisk enough for a rapid sequence of page taps;
    released drags keep a gentler landing that follows the reader's hand.
    Damping sits just under critical so paper flexes without clunking. */
const SPRING_K_AUTO = 150;
const SPRING_K_RELEASE = 115;
/** The reader has asked for the next page already: get out of its way. */
const SPRING_K_HURRIED = 420;
const SPRING_DAMPING = 0.88;
/** While dragging, the leaf CHASES the hand through its own little spring —
    paper is compliant, not a rod welded to the pointer. */
const DRAG_FOLLOW_K = 520;

/** Moves the turn on by `dt` seconds, and reports it landed when it has. */
export function stepTurn(motion: BookMotion, dt: number): void {
  if (motion.dragging && motion.leaf !== null) {
    // Compliant drag: progress springs after the pointer's target with a
    // short lag, so the sheet visibly flexes with the hand.
    const k = DRAG_FOLLOW_K;
    const c = 2 * Math.sqrt(k);
    const a = k * (motion.dragTarget - motion.progress) - c * motion.velocity;
    motion.velocity += a * dt;
    motion.progress = Math.min(1, Math.max(0, motion.progress + motion.velocity * dt));
    motion.settleHold = 0;
  } else if (motion.target !== null && motion.leaf !== null) {
    const k = motion.hurried
      ? SPRING_K_HURRIED
      : motion.released
        ? SPRING_K_RELEASE
        : SPRING_K_AUTO;
    const c = 2 * Math.sqrt(k) * SPRING_DAMPING;
    const a = k * (motion.target - motion.progress) - c * motion.velocity;
    motion.velocity += a * dt;
    motion.progress += motion.velocity * dt;
    const nominal =
      Math.abs(motion.progress - motion.target) < SETTLE_PROGRESS_TOLERANCE &&
      Math.abs(motion.velocity) < SETTLE_VELOCITY_TOLERANCE;
    if (nominal) {
      // The spring has arrived; hold the swap until the sheet itself stops
      // moving so wobble and gleam finish on screen, not mid-motion.
      motion.settleHold += dt;
      if (
        settleComplete({
          progressError: motion.progress - motion.target,
          velocity: motion.velocity,
          sheetEnergy: motion.sheetEnergy,
          heldFor: motion.hurried ? Infinity : motion.settleHold,
        })
      ) {
        motion.progress = motion.target;
        motion.velocity = 0;
        motion.settleHold = 0;
        motion.swapReady = true;
        const done = motion.onSettled;
        motion.onSettled = null;
        motion.target = null;
        done?.();
      }
    } else {
      motion.settleHold = 0;
    }
  }
}
