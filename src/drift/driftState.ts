/* What a Drift field is made of, and how a closed book becomes one: a leaf
   for each sheet, at home in its stack and still bound to it. */
import {
  DRIFT_DEV_CELLS,
  DRIFT_LAYER_GAP,
  DRIFT_RELEASE_STAGGER,
  REFERENCE_PAGE_WIDTH,
  SEPARATION_SPEED,
  SEPARATION_SPIN,
  SWING_CAP,
} from "./driftTuning";
import { clamp, hash01 } from "./driftMath";

export type DriftPhase = "loosen" | "adrift" | "landing" | "landed";

export interface DriftVec {
  x: number;
  y: number;
  z: number;
}

export interface DriftLeafState {
  index: number;
  side: "left" | "right";
  /** Depth in its home stack; 0 is the exposed top sheet. */
  layer: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  homeQX: number;
  homeQY: number;
  homeQZ: number;
  homeQW: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
  /** 0 = still bound to the closed book, 1 = fully adrift. */
  release: number;
  /** How flat this page is currently pressed by its neighbours. Driven by the
      overlaps the solver actually fails to clear, so a page jammed into the
      pile flattens while one with open air around it keeps its lean. */
  crowdCap: number;
  /** Worst unmet clearance this page was party to last frame; scratch for the
      cap above, kept on the leaf so the loop allocates nothing. */
  crowdResidual: number;
  /** Seconds after entry before this leaf starts loosening. */
  releaseDelay: number;
  /** Landing glide rate variation so the pile reassembles organically. */
  landRate: number;
  /** Pairwise clearance force, accumulated before integration each step. */
  pairFX: number;
  pairFY: number;
  pairFZ: number;
  /** sin of the out-of-plane tilt, refreshed by the depth projection. */
  swing: number;
  /** World-space in-plane axes and normal, refreshed by the projection. */
  axisUX: number;
  axisUY: number;
  axisUZ: number;
  axisVX: number;
  axisVY: number;
  axisVZ: number;
  axisNX: number;
  axisNY: number;
  axisNZ: number;
  /** How many neighbours crowd this leaf's footprint, refreshed with the
      soft pair pass; crowded pages press flat. */
  crowd: number;
  /** Perspective counter-scale (d - z) / d, capped at 1: the leaf's world
      size shrinks by exactly the factor perspective would magnify it, so a
      floating page never looks zoomed and lands at exactly full size. */
  scale: number;
  /** The drawn sheet's z-deviation from its carrier plane, measured per cell
      over the page. This is what turns clearance from a worst-case constant
      into real collision: two sheets rippling the same way locally need
      almost no gap, while the gap grows exactly where they would touch. */
  devMax: Float32Array;
  devMin: Float32Array;
  sepX: number;
  sepY: number;
  sepZ: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  seedA: number;
  seedB: number;
  seedC: number;
}

export interface DriftPointerInput {
  /** Viewport-centered pointer x in CSS px (clientX - innerWidth / 2). */
  screenX: number;
  /** Viewport-centered pointer y, +up (innerHeight / 2 - clientY). */
  screenY: number;
  inside: boolean;
  pressed: boolean;
  /** Horizontal book-group shift in scene space (bookRestingShift). */
  shift: number;
  /** Camera distance to the z = 0 page plane. */
  cameraDistance: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface DriftFieldParams {
  pw: number;
  ph: number;
  totalLeaves: number;
  currentSpread: number;
  seed: number;
}

export interface DriftField {
  readonly pw: number;
  readonly ph: number;
  readonly leaves: DriftLeafState[];
  phase: DriftPhase;
  time: number;
  /** Index of the leaf held by the pointer, or -1. */
  grabIndex: number;
  grabLocalX: number;
  grabLocalY: number;
  wasPressed: boolean;
  /** Where the press began, and how far it has strayed since — a tap gusts,
      a drag carries a leaf. */
  pressX: number;
  pressY: number;
  pressTravel: number;
  /** Set for one step when a tap releases its gust. */
  puffed: boolean;
  /** Last pointer position on the page plane, for the gust wake. */
  pointerWX: number;
  pointerWY: number;
  pointerTracked: boolean;
  /** Depth-sorted leaf indices and their inverse, rebuilt each projection
      pass so every pairwise correction agrees on one stacking order. */
  readonly order: number[];
  readonly rank: number[];

  /** Rotational inertia of one leaf (unit mass thin plate). */
  readonly inertia: number;
  /** Linear force scale so motion feels page-relative on every viewport. */
  readonly pageScale: number;
  /** Local pick coordinates from the most recent successful pickDriftLeaf. */
  pickLocalX: number;
  pickLocalY: number;
}

export function createDriftField(params: DriftFieldParams): DriftField {
  const { pw, ph, totalLeaves, currentSpread, seed } = params;
  const total = Math.max(0, Math.floor(totalLeaves));
  const spread = clamp(Math.floor(currentSpread), 0, total);
  const leaves: DriftLeafState[] = [];

  for (let index = 0; index < total; index += 1) {
    const side: "left" | "right" = index < spread ? "left" : "right";
    // Left stack: sheet spread-1 is exposed on top; right stack: sheet spread.
    const layer = side === "left" ? spread - 1 - index : index - spread;
    const seedA = hash01(seed + index * 3.7);
    const seedB = hash01(seed + index * 9.1 + 47);
    const seedC = hash01(seed + index * 5.3 + 131);
    const homeZ = layer === 0 ? 0 : -layer * DRIFT_LAYER_GAP;
    // Separation direction: mostly toward the camera, fanning outward from
    // the spine so the book visibly opens apart rather than lifting as one.
    const sx = (side === "left" ? -1 : 1) * (0.24 + 0.5 * seedB);
    const sy = (seedC - 0.5) * 0.8;
    const sz = 0.55 + 0.45 * seedA;
    const length = Math.hypot(sx, sy, sz);
    leaves.push({
      index,
      side,
      layer,
      homeX: side === "left" ? -pw / 2 : pw / 2,
      homeY: 0,
      homeZ,
      homeQX: 0,
      homeQY: side === "left" ? 1 : 0,
      homeQZ: 0,
      homeQW: side === "left" ? 0 : 1,
      x: side === "left" ? -pw / 2 : pw / 2,
      y: 0,
      z: homeZ,
      qx: 0,
      qy: side === "left" ? 1 : 0,
      qz: 0,
      qw: side === "left" ? 0 : 1,
      vx: 0,
      vy: 0,
      vz: 0,
      wx: 0,
      wy: 0,
      wz: 0,
      release: 0,
      crowdCap: SWING_CAP,
      crowdResidual: 0,
      // Top sheets loosen first: the book peels open from its exposed faces.
      releaseDelay:
        (layer / Math.max(1, total - 1)) * DRIFT_RELEASE_STAGGER * 0.6 +
        seedB * DRIFT_RELEASE_STAGGER * 0.4,
      landRate: 0.85 + 0.3 * seedA,
      pairFX: 0,
      pairFY: 0,
      pairFZ: 0,
      swing: 0,
      crowd: 0,
      axisUX: 1,
      axisUY: 0,
      axisUZ: 0,
      axisVX: 0,
      axisVY: 1,
      axisVZ: 0,
      axisNX: 0,
      axisNY: 0,
      axisNZ: 1,
      scale: 1,
      sepX: (sx / length) * SEPARATION_SPEED,
      sepY: (sy / length) * SEPARATION_SPEED,
      sepZ: (sz / length) * SEPARATION_SPEED,
      // Departure spin is roll-dominant: the pile starts at a 2.3px pitch,
      // where any early out-of-plane tilt slices straight into a neighbour.
      spinX: (seedA - 0.5) * SEPARATION_SPIN * 0.3,
      spinY: (seedB - 0.5) * SEPARATION_SPIN * 0.3,
      spinZ: (seedC - 0.5) * SEPARATION_SPIN * 1.6,
      devMax: new Float32Array(DRIFT_DEV_CELLS),
      devMin: new Float32Array(DRIFT_DEV_CELLS),
      seedA,
      seedB,
      seedC,
    });
  }

  return {
    pw,
    ph,
    leaves,
    phase: "loosen",
    time: 0,
    grabIndex: -1,
    grabLocalX: 0,
    grabLocalY: 0,
    wasPressed: false,
    pressX: 0,
    pressY: 0,
    pressTravel: 0,
    puffed: false,
    pointerWX: 0,
    pointerWY: 0,
    pointerTracked: false,
    order: leaves.map((leaf) => leaf.index),
    rank: leaves.map((leaf) => leaf.index),
    inertia: (pw * pw + ph * ph) / 12,
    pageScale: pw / REFERENCE_PAGE_WIDTH,
    pickLocalX: 0,
    pickLocalY: 0,
  };
}
