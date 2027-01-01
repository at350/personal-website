/* The one object the hand, the springs and the scene share. The stage writes
   where the pointer is and what is being turned; the scene writes back how far
   the paper has come. It changes every frame, outside React. */

import type { LeafVertex } from "./bend";

export interface BookMotion {
  /** Leaf in flight (engine sheet index) or null. */
  leaf: number | null;
  current: number;
  /** Turn progress of the leaf, 0..1. */
  progress: number;
  velocity: number;
  /** Spring target when settling, or null while dragging. */
  target: number | null;
  /** Where the hand wants the leaf while dragging; the leaf springs after it. */
  dragTarget: number;
  dragging: boolean;
  /** Recorded pointer height, -1 bottom edge to +1 top edge. */
  grabY: number;
  /** Live vertical travel of the held point in local paper pixels. */
  grabOffsetY: number;
  /** Physical turn direction so the grabbed row leads in either direction. */
  turnDirection: 1 | -1;
  /** True when the current settle came from a released drag (snappier spring). */
  released: boolean;
  /** Set by the pointer-up handler; the reducer mirror consumes it. An
      explicit marker — progress alone cannot distinguish a drag released at
      an exact extreme from an auto turn that must re-seed from the far side. */
  releasedDrag: boolean;
  /** The reader has asked for another page while this one is in the air. */
  hurried: boolean;
  /** Physical motion of the sheet solver, written by the leaf each frame. */
  sheetEnergy: number;
  /** Seconds the settle gate has held a nominally landed turn. */
  settleHold: number;
  /** The settle gate has fired; the leaf is down and awaiting unmount. The
      material must reproduce the canonical page texture from here on, even if
      the gate fired via the hold cap with residual sheet energy. */
  swapReady: boolean;
  /** Horizontal book shift in px (centers the closed cover). */
  shift: number;
  /** Screen-space spine position recorded at turn start. */
  turnShift: number;
  /** Live post-physics cover geometry used to center its projected footprint. */
  coverVertices: readonly LeafVertex[] | null;
  /** Pointer position -1..1 for parallax. */
  pointerX: number;
  pointerY: number;
  pointerActive: boolean;
  /** Always-live pointer channel for the cover foil. Chassis parallax freezes
      during a turn, but the light field should keep following the hand. */
  foilPointerX: number;
  foilPointerY: number;
  /** Pointer pose recorded at turn start so dragging paper does not also yaw
      the entire book beneath the hand. */
  turnPointerX: number;
  turnPointerY: number;
  turnPointerActive: boolean;
  /** Damped visibility of the foil while the resting cover is pointer-tilted. */
  foilTilt: number;
  /**
   * Presentation pose target: 0 = three-quarter display object (spine, top
   * edge and cover all visible — the Stripe Press stance), 1 = flat reading
   * position where the live DOM takes over.
   */
  poseTarget: number;
  /** Smoothed pose value, written by the scene each frame. */
  pose: number;
  /** Pose recorded when a turn begins; the stage stays fixed while paper moves. */
  turnPose: number;
  /** Exact geometric readiness of the WebGL-to-DOM handoff. */
  handoff: number;
  /** Scene to stage: report pose and subpixel handoff readiness. */
  onPose: ((pose: number, handoff: number) => void) | null;
  onSettled: (() => void) | null;
  /** How far the packet of light leaves has come, 0..1. */
  riffleProgress: number;
  /** How far over the front and the back cover are, 0..1, when they are among
      the packet's leaves. */
  frontTurn: number | null;
  backTurn: number | null;
}
