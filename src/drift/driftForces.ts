/* Everything that pushes a leaf about while it is adrift. Each force adds to
   one shared push; driftField turns the total into motion. */
import {
  ALIGN_TORQUE,
  AMBIENT_ACCEL,
  AMBIENT_ROLL_TORQUE,
  AMBIENT_TORQUE,
  CONTAIN_ACCEL,
  CONTAIN_BRAKE,
  CONTAIN_MARGIN_X_RATIO,
  CONTAIN_MARGIN_Y_RATIO,
  CONTAIN_Z_MAX_RATIO,
  CONTAIN_Z_MIN_RATIO,
  CROWD_ALIGN_BOOST,
  CROWD_WIND_SHIELD,
  DRIFT_CURRENT_ACCEL,
  DRIFT_CURRENT_RADIUS_RATIO,
  GRAB_DAMPING,
  GRAB_LIFT_BAND,
  GRAB_LIFT_RATE,
  GRAB_STIFFNESS,
  GRAB_WAKE_ALIGN_BOOST,
  GUST_WAKE_COUPLING,
  GUST_WAKE_DISPERSION,
  GUST_WAKE_RADIUS_RATIO,
  PAIR_HARD_X_RATIO,
  PAIR_HARD_Y_RATIO,
  PAIR_LATERAL_ACCEL,
  PAIR_PUSH_ACCEL,
  PAIR_XY_REACH_RATIO,
  PAIR_Z_CLEARANCE,
} from "./driftTuning";
import { clamp, rotate, TAU } from "./driftMath";
import { pointerPointAtDepth, type DriftWake } from "./driftPointer";
import type {
  DriftField,
  DriftLeafState,
  DriftPointerInput,
  DriftVec,
} from "./driftState";

/** The force and torque gathered on one leaf during a step. */
export interface DriftPush {
  fx: number;
  fy: number;
  fz: number;
  tx: number;
  ty: number;
  tz: number;
}

const pointScratch: DriftVec = { x: 0, y: 0, z: 0 };
const gripScratch: DriftVec = { x: 0, y: 0, z: 0 };

/** Pairwise clearance: any two released leaves that overlap in the viewing
    plane shuffle apart, depth-first. O(n²) over eleven leaves is nothing. */
export function gatherPairForces(field: DriftField) {
  const reach = field.pw * PAIR_XY_REACH_RATIO;
  for (const leaf of field.leaves) {
    leaf.pairFX = 0;
    leaf.pairFY = 0;
    leaf.pairFZ = 0;
    leaf.crowd = 0;
  }
  for (let i = 0; i < field.leaves.length; i += 1) {
    const a = field.leaves[i]!;
    if (a.release <= 0) continue;
    for (let j = i + 1; j < field.leaves.length; j += 1) {
      const b = field.leaves[j]!;
      if (b.release <= 0) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lateral = Math.hypot(dx, dy);
      if (lateral >= reach) continue;
      const dz = b.z - a.z;
      const gap = Math.abs(dz);
      if (gap >= PAIR_Z_CLEARANCE) continue;
      // Perfectly co-planar pairs (the freshly loosened pile) break the tie
      // deterministically: the later sheet steps toward the camera.
      const direction = dz !== 0 ? Math.sign(dz) : 1;
      const deficit = (PAIR_Z_CLEARANCE - gap) / PAIR_Z_CLEARANCE;
      const closeness = 1 - lateral / reach;
      const gate = a.release * b.release;
      a.crowd += closeness * gate;
      b.crowd += closeness * gate;
      const push = PAIR_PUSH_ACCEL * deficit * closeness * gate * 0.5;
      a.pairFZ -= direction * push;
      b.pairFZ += direction * push;
      if (lateral > 1e-3) {
        const shrug =
          PAIR_LATERAL_ACCEL * deficit * closeness * gate * 0.5;
        const nx = dx / lateral;
        const ny = dy / lateral;
        a.pairFX -= nx * shrug;
        a.pairFY -= ny * shrug;
        b.pairFX += nx * shrug;
        b.pairFY += ny * shrug;
      }
    }
  }
}

/** Ambient air: slow incommensurate sines per leaf so the scene never
    freezes but never reads as turbulence either. */
export function pushByAir(
  field: DriftField,
  leaf: DriftLeafState,
  push: DriftPush,
) {
  const r = leaf.release;
  const t = field.time;
  const amb = AMBIENT_ACCEL * field.pageScale * r;
  push.fx +=
    amb *
    (0.6 * Math.sin(t * 0.37 + leaf.seedA * TAU) +
      0.4 * Math.sin(t * 0.11 + leaf.seedB * TAU + leaf.y * 0.003));
  push.fy +=
    amb *
    (0.6 * Math.sin(t * 0.29 + leaf.seedB * TAU) +
      0.4 * Math.sin(t * 0.13 + leaf.seedC * TAU + leaf.x * 0.003));
  push.fz += amb * 0.5 * Math.sin(t * 0.17 + leaf.seedC * TAU);
  const ambientSpin = AMBIENT_TORQUE * r * field.inertia;
  push.tx += ambientSpin * 0.8 * Math.sin(t * 0.23 + leaf.seedC * TAU);
  push.ty += ambientSpin * 0.9 * Math.sin(t * 0.19 + leaf.seedA * TAU);
  push.tz += ambientSpin * Math.sin(t * 0.31 + leaf.seedB * TAU);
  // Spin about the sheet's own normal costs no clearance, so the ambient
  // air drives it hard: slow enough to read as a drift rather than a
  // propeller, but a wheel the eye can actually follow.
  const ambientRoll =
    AMBIENT_ROLL_TORQUE *
    r *
    field.inertia *
    (0.7 * Math.sin(t * 0.21 + leaf.seedA * TAU) +
      0.3 * Math.sin(t * 0.47 + leaf.seedB * TAU));
  push.tx += leaf.axisNX * ambientRoll;
  push.ty += leaf.axisNY * ambientRoll;
  push.tz += leaf.axisNZ * ambientRoll;
}

/** Broadside-on preference: torque along n × ẑ eases the sheet's normal
    toward whichever camera-facing pole it is already nearest, so flipped
    leaves stay flipped and every sheet wobbles instead of knifing. */
export function turnBroadside(
  field: DriftField,
  leaf: DriftLeafState,
  push: DriftPush,
) {
  const r = leaf.release;
  rotate(leaf.qx, leaf.qy, leaf.qz, leaf.qw, 0, 0, 1, gripScratch);
  const facing = gripScratch.z >= 0 ? 1 : -1;
  // Crowded pages press flat, and pages in a held leaf's path press
  // flatter still — dropping the tilt reach that drives depth demand.
  let alignBoost = 1 + CROWD_ALIGN_BOOST * Math.min(2.5, leaf.crowd);
  if (field.grabIndex >= 0 && field.grabIndex !== leaf.index) {
    const held = field.leaves[field.grabIndex]!;
    const px = (leaf.x - held.x) / (field.pw * PAIR_HARD_X_RATIO);
    const py = (leaf.y - held.y) / (field.ph * PAIR_HARD_Y_RATIO);
    const proximity = 1 - Math.min(1, px * px + py * py);
    alignBoost += GRAB_WAKE_ALIGN_BOOST * proximity;
  }
  const alignGain = ALIGN_TORQUE * alignBoost * field.inertia * r * facing;
  push.tx += gripScratch.y * alignGain;
  push.ty += -gripScratch.x * alignGain;
}

/** The pointer's wind: a radial push away from the hand plus the directional
    wake of the hand's own motion, both applied at the point of the sheet
    nearest the pointer, so pages tumble and wheel away instead of sliding
    off in formation. */
export function pushByHand(
  field: DriftField,
  leaf: DriftLeafState,
  input: DriftPointerInput,
  wake: DriftWake,
  push: DriftPush,
) {
  const r = leaf.release;
  const currentRadius = field.pw * DRIFT_CURRENT_RADIUS_RATIO;
    pointerPointAtDepth(input, leaf.z, pointScratch);
    const dx = leaf.x - pointScratch.x;
    const dy = leaf.y - pointScratch.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= 1e-3) return;
    const shield = 1 / (1 + CROWD_WIND_SHIELD * leaf.crowd);
    const falloff = Math.exp(
      -(distance * distance) / (currentRadius * currentRadius),
    );
    const strength =
      DRIFT_CURRENT_ACCEL * field.pageScale * falloff * r * shield;
    const wakeRadius = field.pw * GUST_WAKE_RADIUS_RATIO;
    const wakeFalloff = Math.exp(
      -(distance * distance) / (wakeRadius * wakeRadius),
    );
    const wakeGain = GUST_WAKE_COUPLING * wakeFalloff * r * shield;
    // Real gusts disperse: each leaf rides the wake with its own seeded
    // sideways bias, so a sweep fans the pile out instead of herding
    // every page into the corridor of the hand.
    const disperse = (leaf.seedB - 0.5) * GUST_WAKE_DISPERSION;
    const cfx =
      (dx / distance) * strength + (wake.x - wake.y * disperse) * wakeGain;
    const cfy =
      (dy / distance) * strength + (wake.y + wake.x * disperse) * wakeGain;
    push.fx += cfx;
    push.fy += cfy;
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
    push.tx += -gripScratch.z * cfy;
    push.ty += gripScratch.z * cfx;
    push.tz += gripScratch.x * cfy - gripScratch.y * cfx;
}

/** The pull of the hand on the page it holds. */
export function pullToHand(
  field: DriftField,
  leaf: DriftLeafState,
  input: DriftPointerInput,
  push: DriftPush,
) {
  const zMax = field.ph * CONTAIN_Z_MAX_RATIO;
    // Lift the held page toward the hand, above the pile it crosses.
    push.fz += (zMax * GRAB_LIFT_BAND - leaf.z) * GRAB_LIFT_RATE;
    // Critically-damped spring from the gripped point of the sheet to the
    // pointer ray at the grip's own depth — dragging never changes depth.
    rotate(
      leaf.qx,
      leaf.qy,
      leaf.qz,
      leaf.qw,
      field.grabLocalX,
      field.grabLocalY,
      0,
      gripScratch,
    );
    const gx = leaf.x + gripScratch.x;
    const gy = leaf.y + gripScratch.y;
    const gz = leaf.z + gripScratch.z;
    pointerPointAtDepth(input, gz, pointScratch);
    const gvx = leaf.vx + leaf.wy * gripScratch.z - leaf.wz * gripScratch.y;
    const gvy = leaf.vy + leaf.wz * gripScratch.x - leaf.wx * gripScratch.z;
    const gvz = leaf.vz + leaf.wx * gripScratch.y - leaf.wy * gripScratch.x;
    const gfx = GRAB_STIFFNESS * (pointScratch.x - gx) - GRAB_DAMPING * gvx;
    const gfy = GRAB_STIFFNESS * (pointScratch.y - gy) - GRAB_DAMPING * gvy;
    const gfz = GRAB_STIFFNESS * (pointScratch.z - gz) - GRAB_DAMPING * gvz;
    push.fx += gfx;
    push.fy += gfy;
    push.fz += gfz;
    push.tx += gripScratch.y * gfz - gripScratch.z * gfy;
    push.ty += gripScratch.z * gfx - gripScratch.x * gfz;
    push.tz += gripScratch.x * gfy - gripScratch.y * gfx;
}

/** Soft containment: leaves may approach the viewport edge but a growing
    counter-force (plus a brake on the outward velocity) always turns them
    around before any part could leave the screen for long. */
export function keepInView(
  field: DriftField,
  leaf: DriftLeafState,
  input: DriftPointerInput,
  push: DriftPush,
) {
  const r = leaf.release;
  const zMax = field.ph * CONTAIN_Z_MAX_RATIO;
  const perspective = Math.max(
    0.4,
    (input.cameraDistance - leaf.z) / input.cameraDistance,
  );
  const boundX = Math.max(
    30,
    (input.viewportWidth / 2) * perspective - field.pw * CONTAIN_MARGIN_X_RATIO,
  );
  const boundY = Math.max(
    24,
    (input.viewportHeight / 2) * perspective -
      field.ph * CONTAIN_MARGIN_Y_RATIO,
  );
  const cx = leaf.x + input.shift;
  if (cx > boundX) {
    push.fx -= (cx - boundX) * CONTAIN_ACCEL * r + CONTAIN_BRAKE * Math.max(0, leaf.vx);
  } else if (cx < -boundX) {
    push.fx += (-boundX - cx) * CONTAIN_ACCEL * r - CONTAIN_BRAKE * Math.min(0, leaf.vx);
  }
  if (leaf.y > boundY) {
    push.fy -= (leaf.y - boundY) * CONTAIN_ACCEL * r + CONTAIN_BRAKE * Math.max(0, leaf.vy);
  } else if (leaf.y < -boundY) {
    push.fy += (-boundY - leaf.y) * CONTAIN_ACCEL * r - CONTAIN_BRAKE * Math.min(0, leaf.vy);
  }
  if (leaf.z > zMax) {
    push.fz -= (leaf.z - zMax) * CONTAIN_ACCEL * r + CONTAIN_BRAKE * Math.max(0, leaf.vz);
  } else if (leaf.z < field.ph * CONTAIN_Z_MIN_RATIO) {
    push.fz +=
      (field.ph * CONTAIN_Z_MIN_RATIO - leaf.z) * CONTAIN_ACCEL * r -
      CONTAIN_BRAKE * Math.min(0, leaf.vz);
  }
}
