/* What the reader's hand does to the field: where it points, which page it
   takes hold of, how fast it sweeps by, and the gust a tap lets go. */
import {
  DRIFT_PUFF_RADIUS_RATIO,
  DRIFT_PUFF_SPEED,
  DRIFT_TAP_SLOP,
  GRAB_PICK_PAD,
  GUST_WAKE_SPEED_CAP,
  PUFF_TUMBLE,
} from "./driftTuning";
import { clamp, rotate, TAU } from "./driftMath";
import type { DriftField, DriftPointerInput, DriftVec } from "./driftState";

export interface DriftWake {
  x: number;
  y: number;
}

/** Where the pointer ray crosses the plane at depth z, in group-local space. */
export function pointerPointAtDepth(
  input: DriftPointerInput,
  z: number,
  out: DriftVec,
) {
  const t = (input.cameraDistance - z) / input.cameraDistance;
  out.x = -input.shift + input.screenX * t;
  out.y = input.screenY * t;
  out.z = z;
}

const pickScratch: DriftVec = { x: 0, y: 0, z: 0 };
const pickScratch2: DriftVec = { x: 0, y: 0, z: 0 };

/**
 * Closest leaf under the pointer ray, or -1. On a hit the leaf-local grip
 * point is left in field.pickLocalX/Y so a grab can start without a second
 * intersection pass.
 */
export function pickDriftLeaf(field: DriftField, input: DriftPointerInput): number {
  const d = input.cameraDistance;
  const rox = -input.shift;
  const roy = 0;
  const roz = d;
  const rdx = input.screenX;
  const rdy = input.screenY;
  const rdz = -d;
  let best = -1;
  let bestS = Infinity;

  for (const leaf of field.leaves) {
    // Picking respects the perspective counter-scale: the rendered sheet is
    // leaf.scale of its nominal size, so the hit rectangle is too.
    const halfW = (field.pw / 2) * leaf.scale + GRAB_PICK_PAD;
    const halfH = (field.ph / 2) * leaf.scale + GRAB_PICK_PAD;
    // Ray into the leaf frame: rotate by the conjugate quaternion.
    rotate(
      -leaf.qx,
      -leaf.qy,
      -leaf.qz,
      leaf.qw,
      rox - leaf.x,
      roy - leaf.y,
      roz - leaf.z,
      pickScratch,
    );
    rotate(-leaf.qx, -leaf.qy, -leaf.qz, leaf.qw, rdx, rdy, rdz, pickScratch2);
    if (Math.abs(pickScratch2.z) < 1e-6) continue;
    const s = -pickScratch.z / pickScratch2.z;
    if (s <= 0 || s >= bestS) continue;
    const hx = pickScratch.x + pickScratch2.x * s;
    const hy = pickScratch.y + pickScratch2.y * s;
    if (Math.abs(hx) > halfW || Math.abs(hy) > halfH) continue;
    best = leaf.index;
    bestS = s;
    field.pickLocalX = clamp(
      hx,
      (-field.pw / 2) * leaf.scale,
      (field.pw / 2) * leaf.scale,
    );
    field.pickLocalY = clamp(
      hy,
      (-field.ph / 2) * leaf.scale,
      (field.ph / 2) * leaf.scale,
    );
  }
  return best;
}

const pointScratch: DriftVec = { x: 0, y: 0, z: 0 };
const gripScratch: DriftVec = { x: 0, y: 0, z: 0 };

/** A radial shove from the pointer to every leaf — the click gust. */
function applyPuff(field: DriftField, input: DriftPointerInput) {
  const radius = field.pw * DRIFT_PUFF_RADIUS_RATIO;
  for (const leaf of field.leaves) {
    if (leaf.release <= 0) continue;
    pointerPointAtDepth(input, leaf.z, pointScratch);
    const dx = leaf.x - pointScratch.x;
    const dy = leaf.y - pointScratch.y;
    const distance = Math.hypot(dx, dy);
    const falloff = Math.exp(-(distance * distance) / (radius * radius));
    const impulse =
      DRIFT_PUFF_SPEED * field.pageScale * falloff * leaf.release;
    // A hit square in the middle of a sheet has no radial direction to push
    // along; give it a seeded one so the strongest hit is never the stillest.
    const away = distance > 1e-3
      ? { x: dx / distance, y: dy / distance }
      : { x: Math.cos(leaf.seedA * TAU), y: Math.sin(leaf.seedA * TAU) };
    const jx = away.x * impulse;
    const jy = away.y * impulse;
    // Air catching a sheet sets it tumbling; the lever arm below cannot do
    // this for a centred hit, so the gust supplies the spin directly.
    const tumble = PUFF_TUMBLE * falloff * leaf.release;
    leaf.wx += (leaf.seedB - 0.5) * tumble;
    leaf.wy += (leaf.seedC - 0.5) * tumble;
    leaf.wz += (leaf.seedA - 0.5) * tumble;
    // A gust also catches the sheet off-center: the closest point on the
    // leaf to the pointer carries the impulse, so nearby leaves tumble away
    // instead of translating like pushed cards.
    rotate(
      -leaf.qx,
      -leaf.qy,
      -leaf.qz,
      leaf.qw,
      pointScratch.x - leaf.x,
      pointScratch.y - leaf.y,
      pointScratch.z - leaf.z,
      gripScratch,
    );
    const halfW = (field.pw / 2) * leaf.scale;
    const halfH = (field.ph / 2) * leaf.scale;
    const lx = clamp(gripScratch.x, -halfW, halfW);
    const ly = clamp(gripScratch.y, -halfH, halfH);
    rotate(leaf.qx, leaf.qy, leaf.qz, leaf.qw, lx, ly, 0, gripScratch);
    leaf.vx += jx;
    leaf.vy += jy;
    leaf.vz += impulse * 0.25;
    leaf.wx += (gripScratch.y * impulse * 0.25 - gripScratch.z * jy) / field.inertia;
    leaf.wy += (gripScratch.z * jx - gripScratch.x * impulse * 0.25) / field.inertia;
    leaf.wz += (gripScratch.x * jy - gripScratch.y * jx) / field.inertia;
  }
  field.puffed = true;
}

/** The gust wake: pointer velocity across the page plane, the directional
    half of the wind. Tracked every frame so a still cursor blows nothing. */
export function trackWake(
  field: DriftField,
  input: DriftPointerInput,
  dt: number,
  wake: DriftWake,
) {
  pointerPointAtDepth(input, 0, pointScratch);
  wake.x = 0;
  wake.y = 0;
  if (input.inside && field.pointerTracked) {
    wake.x = clamp(
      (pointScratch.x - field.pointerWX) / dt,
      -GUST_WAKE_SPEED_CAP,
      GUST_WAKE_SPEED_CAP,
    );
    wake.y = clamp(
      (pointScratch.y - field.pointerWY) / dt,
      -GUST_WAKE_SPEED_CAP,
      GUST_WAKE_SPEED_CAP,
    );
  }
  field.pointerWX = pointScratch.x;
  field.pointerWY = pointScratch.y;
  field.pointerTracked = input.inside;
}

/** Presses and releases: a press takes hold of the page under it, and a
    release that never strayed was a tap, which gusts. */
export function followHand(field: DriftField, input: DriftPointerInput) {
  const pressedEdge = input.pressed && !field.wasPressed;
  const releasedEdge = !input.pressed && field.wasPressed;
  if (pressedEdge) {
    field.pressX = input.screenX;
    field.pressY = input.screenY;
    field.pressTravel = 0;
    // The grab still engages on the press itself, so dragging a leaf stays
    // immediate; only the gust waits to see whether this was a tap.
    if (input.inside) {
      const hit = pickDriftLeaf(field, input);
      if (hit >= 0) {
        field.grabIndex = hit;
        field.grabLocalX = field.pickLocalX;
        field.grabLocalY = field.pickLocalY;
      }
    }
  } else if (input.pressed) {
    field.pressTravel = Math.max(
      field.pressTravel,
      Math.hypot(input.screenX - field.pressX, input.screenY - field.pressY),
    );
  }
  if (releasedEdge) {
    const tapped = field.pressTravel <= DRIFT_TAP_SLOP;
    // Let the held leaf go BEFORE the gust, so a tap on a page shoves that
    // page too rather than gusting everything except the one clicked.
    field.grabIndex = -1;
    if (tapped && input.inside) applyPuff(field, input);
  }
  if (!input.pressed) field.grabIndex = -1;
  field.wasPressed = input.pressed;
}
