/* Where the rigid leaf meets the paper drawn on it: the pose handed to the
   sheet solver, how far the solved sheet strays from it, and how freely it
   may bend. */
import {
  DRIFT_DEV_GRID,
  DRIFT_FLEX_FLOOR,
  SWING_CAP,
} from "./driftTuning";
import { clamp } from "./driftMath";
import type { DriftLeafState, DriftVec } from "./driftState";

/** How freely this page may bend right now, 0..1. A page with open air around
    it flexes fully; one pressed into the pile stiffens. The pile's depth
    simply cannot hold every page bulging at full amplitude at once, and the
    two ways out of that are a page that flexes less or a page that passes
    through its neighbour — the second reads far worse than the first. */
export function driftLeafFlex(leaf: DriftLeafState) {
  return (
    DRIFT_FLEX_FLOOR + (1 - DRIFT_FLEX_FLOOR) * (leaf.crowdCap / SWING_CAP)
  );
}

/**
 * Records how far a solved sheet rises above and dips below its carrier
 * plane, per cell of the page. The clearance between leaves is computed from
 * these numbers, so what the eye sees is what collides: two pages rippling
 * the same way locally need almost no gap, while the gap opens exactly where
 * their surfaces would meet. Grid order matches the guide: rows top to
 * bottom, column 0 the spine.
 */
export function recordDriftDeviation(
  leaf: DriftLeafState,
  vertices: readonly DriftVec[],
  guide: readonly DriftVec[],
  segments: number,
  rows: number,
) {
  const { devMax, devMin } = leaf;
  devMax.fill(-Infinity);
  devMin.fill(Infinity);
  const columns = segments + 1;
  for (let index = 0; index < vertices.length; index += 1) {
    const column = index % columns;
    const row = (index - column) / columns;
    const u = -1 + (2 * column) / segments;
    const v = 1 - (2 * row) / rows;
    const cellI = clamp(
      Math.floor(((u + 1) / 2) * DRIFT_DEV_GRID),
      0,
      DRIFT_DEV_GRID - 1,
    );
    const cellJ = clamp(
      Math.floor(((v + 1) / 2) * DRIFT_DEV_GRID),
      0,
      DRIFT_DEV_GRID - 1,
    );
    const cell = cellJ * DRIFT_DEV_GRID + cellI;
    const deviation = vertices[index]!.z - guide[index]!.z;
    if (deviation > devMax[cell]!) devMax[cell] = deviation;
    if (deviation < devMin[cell]!) devMin[cell] = deviation;
  }
  for (let cell = 0; cell < devMax.length; cell += 1) {
    if (devMax[cell] === -Infinity) devMax[cell] = 0;
    if (devMin[cell] === Infinity) devMin[cell] = 0;
  }
}

/**
 * Writes the carrier-transformed rest grid into a preallocated guide array —
 * the target surface the sheet solver then flexes against. One rotation
 * matrix per leaf per frame beats half a thousand quaternion sandwiches.
 * The matrix folds in leaf.scale, the perspective counter-scale that keeps
 * a floating page's apparent size constant at any depth. Grid order matches
 * PlaneGeometry: rows top to bottom, column 0 the spine.
 */
export function writeDriftLeafGuide(
  leaf: DriftLeafState,
  columnsX: ArrayLike<number>,
  rowsY: ArrayLike<number>,
  guide: DriftVec[],
) {
  const { qx, qy, qz, qw, scale } = leaf;
  const m00 = (1 - 2 * (qy * qy + qz * qz)) * scale;
  const m01 = 2 * (qx * qy - qz * qw) * scale;
  const m10 = 2 * (qx * qy + qz * qw) * scale;
  const m11 = (1 - 2 * (qx * qx + qz * qz)) * scale;
  const m20 = 2 * (qx * qz - qy * qw) * scale;
  const m21 = 2 * (qy * qz + qx * qw) * scale;
  let vertex = 0;
  for (let row = 0; row < rowsY.length; row += 1) {
    const ly = rowsY[row]!;
    for (let column = 0; column < columnsX.length; column += 1) {
      const lx = columnsX[column]!;
      const point = guide[vertex]!;
      point.x = leaf.x + m00 * lx + m01 * ly;
      point.y = leaf.y + m10 * lx + m11 * ly;
      point.z = leaf.z + m20 * lx + m21 * ly;
      vertex += 1;
    }
  }
}
