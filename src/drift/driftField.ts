/* Pure weightless-leaf dynamics for Drift mode. Each physical leaf gets a
   rigid "carrier" pose (position + orientation + velocities) that the paper
   sheet solver then flexes around. Everything here is deterministic: seeded
   per-leaf phases, sums of incommensurate sines for ambient air, no clocks
   and no Math.random, so two fields stepped with the same inputs stay
   bit-identical — the same contract burnField keeps for Ignite.

   Frames: coordinates are group-local book space (world units are CSS px).
   The spine rests at x = 0, +z faces the camera. The camera sits at
   (-shift, 0, cameraDistance) in this frame because the whole book group is
   shifted by `shift` in scene space. A leaf's local frame is centered on the
   sheet: local x = -pw/2 is the spine edge (sheet column 0), +y is up.

   This file is the frame: what happens in which order. The parts are beside
   it. driftState says what a field is, driftTuning holds the numbers,
   driftPointer the hand, driftForces the pushes, driftClearance the room
   between pages, driftLanding the way home and driftSheet the paper. */
import { clampSwing, projectDepthClearance } from "./driftClearance";
import {
  gatherPairForces,
  keepInView,
  pullToHand,
  pushByAir,
  pushByHand,
  turnBroadside,
  type DriftPush,
} from "./driftForces";
import { stepLanding } from "./driftLanding";
import { clamp, smoothstep01 } from "./driftMath";
import { followHand, trackWake, type DriftWake } from "./driftPointer";
import type {
  DriftField,
  DriftLeafState,
  DriftPointerInput,
} from "./driftState";
import {
  ANGULAR_DAMPING,
  CROWD_SPIN_DAMPING,
  DRIFT_MAX_ROLL,
  DRIFT_MAX_SPEED,
  DRIFT_MAX_SPIN,
  DRIFT_PAGE_SCALE,
  DRIFT_RELEASE_SECONDS,
  GRABBED_EXTRA_DAMPING,
  GRABBED_SWING_CAP,
  LINEAR_DAMPING,
  ROLL_DAMPING_RATIO,
  SWING_CAP,
} from "./driftTuning";

const wake: DriftWake = { x: 0, y: 0 };
const push: DriftPush = { fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0 };

/** The size a leaf is drawn at: small in flight, full at home, and never
    magnified by coming nearer the camera. */
const drawnScale = (leaf: DriftLeafState, input: DriftPointerInput) =>
  (1 - (1 - DRIFT_PAGE_SCALE) * leaf.release) *
  Math.min(1, (input.cameraDistance - leaf.z) / input.cameraDistance);

/** Lets the leaves go one after another, each with its own departure. */
function loosen(field: DriftField) {
  let allReleased = true;
  for (const leaf of field.leaves) {
    const target = smoothstep01(
      (field.time - leaf.releaseDelay) / DRIFT_RELEASE_SECONDS,
    );
    const gain = target - leaf.release;
    if (gain > 0) {
      // Separation speed is tied to the release rate: over the whole fade
      // each leaf gains exactly its seeded departure velocity, however the
      // frame cadence slices the window.
      leaf.vx += leaf.sepX * field.pageScale * gain;
      leaf.vy += leaf.sepY * field.pageScale * gain;
      leaf.vz += leaf.sepZ * field.pageScale * gain;
      leaf.wx += leaf.spinX * gain;
      leaf.wy += leaf.spinY * gain;
      leaf.wz += leaf.spinZ * gain;
      leaf.release = target;
    }
    if (leaf.release < 1) allReleased = false;
  }
  if (allReleased) field.phase = "adrift";
}

/** Turns one step's push into motion: velocity, position, spin and pose. */
function integrate(
  field: DriftField,
  leaf: DriftLeafState,
  push: DriftPush,
  dt: number,
) {
  const grabbed = field.grabIndex === leaf.index;
  const maxSpeed = DRIFT_MAX_SPEED * field.pageScale;

  // Semi-implicit Euler with exponential damping; unit mass.
  leaf.vx += push.fx * dt;
  leaf.vy += push.fy * dt;
  leaf.vz += push.fz * dt;
  const linearDamp = Math.exp(
    -(LINEAR_DAMPING + (grabbed ? GRABBED_EXTRA_DAMPING : 0)) * dt,
  );
  leaf.vx *= linearDamp;
  leaf.vy *= linearDamp;
  leaf.vz *= linearDamp;
  const speed = Math.hypot(leaf.vx, leaf.vy, leaf.vz);
  if (speed > maxSpeed) {
    const cap = maxSpeed / speed;
    leaf.vx *= cap;
    leaf.vy *= cap;
    leaf.vz *= cap;
  }
  leaf.x += leaf.vx * dt;
  leaf.y += leaf.vy * dt;
  leaf.z += leaf.vz * dt;

  leaf.wx += (push.tx / field.inertia) * dt;
  leaf.wy += (push.ty / field.inertia) * dt;
  leaf.wz += (push.tz / field.inertia) * dt;
  // Split the spin into the half that costs depth and the half that does
  // not, then price them separately. Crowding, which exists only to keep
  // the pile inside its depth budget, has no business slowing a roll.
  // Take the normal from the live quaternion rather than leaf.axisN*: the
  // cached axes are refreshed by the depth projection, which the landing
  // collapse skips, and a split against a stale normal would misfile
  // tumble as roll — the one direction that escapes the tumble cap.
  const nx = 2 * (leaf.qx * leaf.qz + leaf.qy * leaf.qw);
  const ny = 2 * (leaf.qy * leaf.qz - leaf.qx * leaf.qw);
  const nz = 1 - 2 * (leaf.qx * leaf.qx + leaf.qy * leaf.qy);
  const rollRate = leaf.wx * nx + leaf.wy * ny + leaf.wz * nz;
  let rollX = nx * rollRate;
  let rollY = ny * rollRate;
  let rollZ = nz * rollRate;
  let tumbleX = leaf.wx - rollX;
  let tumbleY = leaf.wy - rollY;
  let tumbleZ = leaf.wz - rollZ;

  const grabDamp = grabbed ? GRABBED_EXTRA_DAMPING : 0;
  const rollDamp = Math.exp(
    -(ANGULAR_DAMPING * ROLL_DAMPING_RATIO + grabDamp) * dt,
  );
  rollX *= rollDamp;
  rollY *= rollDamp;
  rollZ *= rollDamp;
  const rolled = Math.hypot(rollX, rollY, rollZ);
  if (rolled > DRIFT_MAX_ROLL) {
    const cap = DRIFT_MAX_ROLL / rolled;
    rollX *= cap;
    rollY *= cap;
    rollZ *= cap;
  }

  const tumbleDamp = Math.exp(
    -(ANGULAR_DAMPING * (1 + CROWD_SPIN_DAMPING * Math.min(2.5, leaf.crowd)) +
      grabDamp) *
      dt,
  );
  tumbleX *= tumbleDamp;
  tumbleY *= tumbleDamp;
  tumbleZ *= tumbleDamp;
  const tumbled = Math.hypot(tumbleX, tumbleY, tumbleZ);
  if (tumbled > DRIFT_MAX_SPIN) {
    const cap = DRIFT_MAX_SPIN / tumbled;
    tumbleX *= cap;
    tumbleY *= cap;
    tumbleZ *= cap;
  }

  leaf.wx = rollX + tumbleX;
  leaf.wy = rollY + tumbleY;
  leaf.wz = rollZ + tumbleZ;

  // dq/dt = ω ⊗ q / 2, then renormalize to hold unit length.
  const hx = leaf.wx * 0.5 * dt;
  const hy = leaf.wy * 0.5 * dt;
  const hz = leaf.wz * 0.5 * dt;
  const nqx = leaf.qx + (hx * leaf.qw + hy * leaf.qz - hz * leaf.qy);
  const nqy = leaf.qy + (hy * leaf.qw + hz * leaf.qx - hx * leaf.qz);
  const nqz = leaf.qz + (hz * leaf.qw + hx * leaf.qy - hy * leaf.qx);
  const nqw = leaf.qw + (-hx * leaf.qx - hy * leaf.qy - hz * leaf.qz);
  const norm = Math.hypot(nqx, nqy, nqz, nqw);
  leaf.qx = nqx / norm;
  leaf.qy = nqy / norm;
  leaf.qz = nqz / norm;
  leaf.qw = nqw / norm;
  clampSwing(leaf, grabbed ? GRABBED_SWING_CAP : SWING_CAP);
}

/**
 * Advance the field one frame. Mutates in place with zero allocations; the
 * caller owns the frame cadence (the r3f loop or a test harness).
 */
export function stepDriftField(
  field: DriftField,
  rawDt: number,
  input: DriftPointerInput,
) {
  const dt = clamp(rawDt, 1 / 240, 1 / 30);
  field.time += dt;
  field.puffed = false;

  if (field.phase === "landed") return;
  if (field.phase === "landing") {
    field.wasPressed = input.pressed;
    stepLanding(field, dt);
    for (const leaf of field.leaves) {
      // Same easing as the drifting path. Landing is precisely when the
      // flying size has to be handed back, and dropping the factor here
      // would return the whole difference in a single frame.
      leaf.scale = drawnScale(leaf, input);
    }
    return;
  }

  trackWake(field, input, dt, wake);
  if (field.phase === "loosen") loosen(field);
  followHand(field, input);
  gatherPairForces(field);

  for (const leaf of field.leaves) {
    if (leaf.release <= 0) continue;
    push.fx = 0;
    push.fy = 0;
    push.fz = 0;
    push.tx = 0;
    push.ty = 0;
    push.tz = 0;
    pushByAir(field, leaf, push);
    turnBroadside(field, leaf, push);
    push.fx += leaf.pairFX;
    push.fy += leaf.pairFY;
    push.fz += leaf.pairFZ;
    if (field.grabIndex === leaf.index) pullToHand(field, leaf, input, push);
    else if (input.inside) pushByHand(field, leaf, input, wake, push);
    keepInView(field, leaf, input, push);
    integrate(field, leaf, push, dt);
  }

  projectDepthClearance(field, dt);

  // The perspective counter-scale reads the FINAL depth of the frame, after
  // the projection has had its say, so rendered size never lags a shove.
  for (const leaf of field.leaves) leaf.scale = drawnScale(leaf, input);
}
