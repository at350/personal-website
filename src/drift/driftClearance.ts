/* Keeps the pages from passing through one another. The leaves are ordered by
   depth, moved apart until each pair has the room driftPairs asks for, and
   pressed flat where there is not enough of it. */
import {
  CONTAIN_Z_MAX_RATIO,
  CROWD_MIN_CAP,
  CROWD_RELEASE,
  CROWD_TIGHTEN,
  CROWD_TOLERANCE,
  FLEX_FLOOR_SWEEPS,
  HARD_Z_FLOOR_RATIO,
  HARD_Z_HEADROOM,
  PAIR_HARD_PANIC_STEP,
  PAIR_LATERAL_RELIEF,
  STACK_RELAXATIONS,
  SWING_CAP,
} from "./driftTuning";
import { clamp } from "./driftMath";
import { driftPairClearance, pairFlex } from "./driftPairs";
import type { DriftField, DriftLeafState } from "./driftState";

/** Hard tilt ceiling: rotate the leaf back toward its nearest camera-facing
    pole just enough to stay inside the cap. Applied about the world axis
    n × pole, which never disturbs in-plane roll. */
export function clampSwing(leaf: DriftLeafState, cap: number) {
  const { qx, qy, qz, qw } = leaf;
  const nx = 2 * (qx * qz + qy * qw);
  const ny = 2 * (qy * qz - qx * qw);
  const nz = 1 - 2 * (qx * qx + qy * qy);
  const pole = nz >= 0 ? 1 : -1;
  const cosTilt = clamp(nz * pole, -1, 1);
  if (cosTilt >= Math.cos(cap)) return;
  const axisX = ny * pole;
  const axisY = -nx * pole;
  const axisLength = Math.hypot(axisX, axisY);
  if (axisLength < 1e-6) return;
  const half = (Math.acos(cosTilt) - cap) / 2;
  const s = Math.sin(half) / axisLength;
  const rx = axisX * s;
  const ry = axisY * s;
  const rw = Math.cos(half);
  const cqx = rw * qx + rx * qw + ry * qz;
  const cqy = rw * qy + ry * qw - rx * qz;
  const cqz = rw * qz + rx * qy - ry * qx;
  const cqw = rw * qw - rx * qx - ry * qy;
  const norm = Math.hypot(cqx, cqy, cqz, cqw);
  leaf.qx = cqx / norm;
  leaf.qy = cqy / norm;
  leaf.qz = cqz / norm;
  leaf.qw = cqw / norm;
}

/** Reads a leaf's world axes off its orientation. */
function refreshAxes(leaf: DriftLeafState) {
  const { qx, qy, qz, qw } = leaf;
  leaf.axisUX = 1 - 2 * (qy * qy + qz * qz);
  leaf.axisUY = 2 * (qx * qy + qz * qw);
  leaf.axisUZ = 2 * (qx * qz - qy * qw);
  leaf.axisVX = 2 * (qx * qy - qz * qw);
  leaf.axisVY = 1 - 2 * (qx * qx + qz * qz);
  leaf.axisVZ = 2 * (qy * qz + qx * qw);
  leaf.axisNX = 2 * (qx * qz + qy * qw);
  leaf.axisNY = 2 * (qy * qz - qx * qw);
  leaf.axisNZ = 1 - 2 * (qx * qx + qy * qy);
  leaf.swing = Math.sqrt(
    Math.max(0, 1 - leaf.axisNZ * leaf.axisNZ),
  );
}

/** One stacking order per frame (insertion sort, stable by index). Every
    correction pushes along this order — a pair can never be shoved both
    ways in one frame, which is what used to let near-coplanar sheets
    oscillate straight through each other. */
function sortByDepth(field: DriftField) {
  const { order, rank } = field;
  for (let i = 1; i < order.length; i += 1) {
    const moving = order[i]!;
    const movingZ = field.leaves[moving]!.z;
    let slot = i - 1;
    while (
      slot >= 0 &&
      (field.leaves[order[slot]!]!.z > movingZ ||
        (field.leaves[order[slot]!]!.z === movingZ && order[slot]! > moving))
    ) {
      order[slot + 1] = order[slot]!;
      slot -= 1;
    }
    order[slot + 1] = moving;
  }
  for (let position = 0; position < order.length; position += 1) {
    rank[order[position]!] = position;
  }
}

const zFloorOf = (field: DriftField) => field.ph * HARD_Z_FLOOR_RATIO;
const zCeilOf = (field: DriftField) =>
  field.ph * CONTAIN_Z_MAX_RATIO + HARD_Z_HEADROOM;

/** The lowest a leaf may sit above everything stacked below it, and the leaf
    that sets that floor. */
function floorFor(field: DriftField, position: number) {
  const leaf = field.leaves[field.order[position]!]!;
  let floorZ = zFloorOf(field);
  let binding: DriftLeafState | null = null;
  for (let below = 0; below < position; below += 1) {
    const other = field.leaves[field.order[below]!]!;
    if (other.release <= 0) continue;
    const required = driftPairClearance(field, other, leaf);
    if (required <= 0) continue;
    const need = other.z + required;
    if (need > floorZ) {
      floorZ = need;
      binding = other;
    }
  }
  return { floorZ, binding };
}

/** The highest a leaf may sit below everything stacked above it. */
function ceilFor(field: DriftField, position: number) {
  const leaf = field.leaves[field.order[position]!]!;
  let ceilZ = zCeilOf(field);
  for (let above = position + 1; above < field.order.length; above += 1) {
    const other = field.leaves[field.order[above]!]!;
    if (other.release <= 0) continue;
    const required = driftPairClearance(field, leaf, other);
    if (required <= 0) continue;
    ceilZ = Math.min(ceilZ, other.z - required);
  }
  return ceilZ;
}

/** Moves the leaves toward the depths the pile asks of them, in budgeted
    passes up and down the stack instead of pairwise sweeps. */
function relaxStack(field: DriftField, dt: number) {
  const { order } = field;
  const zFloor = zFloorOf(field);
  const budget = PAIR_HARD_PANIC_STEP * dt;

  // The stack passes are a relaxation, so a single sweep leaves fast motion
  // half-resolved; repeating them costs a few dozen comparisons and lets the
  // pile actually settle within the frame.
  for (let relax = 0; relax < STACK_RELAXATIONS; relax += 1) {
    // Two budgeted, two-sided stack passes instead of pairwise sweeps:
    // extent-based requirements obey the triangle inequality, so satisfying
    // every leaf against its neighbours in rank order covers all pairs, and
    // each move stays inside the leaf's own feasible interval so the passes
    // can never fling a leaf through the constraint it was escaping.
    for (let position = 1; position < order.length; position += 1) {
      const leaf = field.leaves[order[position]!]!;
      if (leaf.release <= 0) continue;
      const { floorZ, binding } = floorFor(field, position);
      if (binding === null || leaf.z >= floorZ) continue;
      const ceilZ = Math.max(ceilFor(field, position), leaf.z);
      const target = Math.min(floorZ, ceilZ);
      const deficit = floorZ - leaf.z;
      leaf.z = Math.min(leaf.z + Math.min(deficit, budget), target);
      // Contact: closing depth speed dies with the squeeze. Only on the
      // first sweep — the relaxation repeats the POSITION solve, and a
      // pinched leaf that cannot move would otherwise be damped again and
      // again for the same single contact.
      if (relax === 0) {
        if (leaf.vz < 0) leaf.vz *= 0.2;
        if (binding.vz > 0) binding.vz *= 0.2;
      }
      // Squeezed pages escape sideways too, draining the very overlap that
      // created the demand. Velocity, not position: containment and the
      // speed cap stay in charge of the outcome.
      const lateralX = leaf.x - binding.x;
      const lateralY = leaf.y - binding.y;
      const lateralLength = Math.hypot(lateralX, lateralY);
      if (relax === 0 && lateralLength > 1e-3) {
        const slide = Math.min(deficit * PAIR_LATERAL_RELIEF, 1400) * dt * 0.5;
        leaf.vx += (lateralX / lateralLength) * slide;
        leaf.vy += (lateralY / lateralLength) * slide;
        binding.vx -= (lateralX / lateralLength) * slide;
        binding.vy -= (lateralY / lateralLength) * slide;
      }
    }
    for (let position = order.length - 1; position >= 0; position -= 1) {
      const leaf = field.leaves[order[position]!]!;
      if (leaf.release <= 0) continue;
      const ceilZ = ceilFor(field, position);
      if (leaf.z > ceilZ) {
        const { floorZ } = floorFor(field, position);
        const target = Math.max(ceilZ, Math.min(floorZ, leaf.z));
        leaf.z = Math.max(leaf.z - budget, target);
        if (leaf.vz > 0) leaf.vz *= 0.2;
      }
      if (leaf.z < zFloor) {
        leaf.z = zFloor;
        if (leaf.vz < 0) leaf.vz = 0;
      }
    }
  }
}

/** Steers how flat each page is pressed by what the stack passes left unmet. */
function steerCrowdCaps(field: DriftField) {
  // What did the passes actually fail to satisfy? That residual — over every
  // overlapping pair, not just the consecutive depth chain — is the signal
  // each page's crowd cap is steered by. Charging it to the two pages in the
  // pair keeps the flattening local: a jam in one corner of the pile does not
  // press the pages drifting freely on the other side.
  for (const leaf of field.leaves) leaf.crowdResidual = 0;
  for (let i = 0; i < field.leaves.length; i += 1) {
    const a = field.leaves[i]!;
    if (a.release <= 0) continue;
    for (let j = i + 1; j < field.leaves.length; j += 1) {
      const b = field.leaves[j]!;
      if (b.release <= 0) continue;
      const lower = a.z <= b.z ? a : b;
      const upper = a.z <= b.z ? b : a;
      const need = driftPairClearance(field, lower, upper);
      if (need <= 0) continue;
      const shortfall = need - (upper.z - lower.z);
      if (shortfall > a.crowdResidual) a.crowdResidual = shortfall;
      if (shortfall > b.crowdResidual) b.crowdResidual = shortfall;
    }
  }
  for (const leaf of field.leaves) {
    leaf.crowdCap =
      leaf.crowdResidual > CROWD_TOLERANCE
        ? Math.max(CROWD_MIN_CAP, leaf.crowdCap * CROWD_TIGHTEN)
        : Math.min(SWING_CAP, leaf.crowdCap * CROWD_RELEASE);
    // Spend the tightened cap now rather than next frame. Waiting a frame
    // would leave the overlap that provoked it on screen for that frame,
    // which is exactly the crossing this is meant to prevent.
    if (leaf.index !== field.grabIndex && leaf.crowdResidual > CROWD_TOLERANCE) {
      clampSwing(leaf, leaf.crowdCap);
      refreshAxes(leaf);
    }
  }
}

/** The last word on depth: no two drawn sheets may touch. */
function keepSheetsApart(field: DriftField) {
  const { rank } = field;
  const zFloor = zFloorOf(field);
  const zCeil = zCeilOf(field);

  // The passes above bound each leaf by its own feasible interval, so a
  // locally impossible chain can leave the floor unmet. This last pass
  // enforces the FLEX floor alone — the clearance the drawn sheets need —
  // which is small enough to always fit the depth range, and so converges.
  for (let sweep = 0; sweep < FLEX_FLOOR_SWEEPS; sweep += 1) {
    let settled = true;
    for (let i = 0; i < field.leaves.length; i += 1) {
      const a = field.leaves[i]!;
      if (a.release <= 0) continue;
      for (let j = i + 1; j < field.leaves.length; j += 1) {
        const b = field.leaves[j]!;
        if (b.release <= 0) continue;
        const direction = rank[b.index]! > rank[a.index]! ? 1 : -1;
        // pairFlex reads the LOWER sheet's crests against the UPPER sheet's
        // dips, so the pair has to be handed over in depth order.
        const need = direction === 1 ? pairFlex(field, a, b) : pairFlex(field, b, a);
        if (need <= 0) continue;
        const gap = (b.z - a.z) * direction;
        if (gap >= need) continue;
        settled = false;
        const push = (need - gap) * 0.5;
        a.z = clamp(a.z - direction * push, zFloor, zCeil);
        b.z = clamp(b.z + direction * push, zFloor, zCeil);
        if ((b.vz - a.vz) * direction < 0) {
          const shared = (a.vz + b.vz) * 0.5;
          a.vz = shared;
          b.vz = shared;
        }
      }
    }
    if (settled) break;
  }
}

/** Position-based non-penetration between overlapping leaves; see the pair
    constants in driftTuning for the contract.

    What a pair needs splits in two, because only one half may be negotiated.
    The TILT half is the sheets' true z-extents: real geometry, but it shrinks
    honestly when crowd pressure presses pages flat. The FLEX half covers how
    far each drawn sheet bows off its carrier plane, and that does not shrink
    just because the pile is crowded — scaling it away is exactly how pages
    whose carriers were properly spaced still crossed on screen. So the flex
    margin is a floor that nothing here may touch. */
export function projectDepthClearance(field: DriftField, dt: number) {
  for (const leaf of field.leaves) refreshAxes(leaf);
  sortByDepth(field);

  // Press the pile as flat as it currently needs to be. The cap is carried
  // between frames and driven by the violations the previous frame actually
  // left behind, so it tightens under a gust and eases off as the pages
  // spread out again — no feasibility estimate to be wrong about.
  for (const leaf of field.leaves) {
    if (leaf.index === field.grabIndex) continue;
    clampSwing(leaf, leaf.crowdCap);
    refreshAxes(leaf);
  }

  relaxStack(field, dt);
  steerCrowdCaps(field);
  keepSheetsApart(field);
}
