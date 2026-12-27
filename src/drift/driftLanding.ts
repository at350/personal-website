/* The way home: every leaf glides back to its place in the stack, and the
   field is landed once all of them are there. */
import {
  DRIFT_LAND_DISTANCE,
  DRIFT_LAND_RATE,
  DRIFT_LAND_SPEED,
  DRIFT_LAND_SPIN,
  DRIFT_RELEASE_SECONDS,
  LAND_ALIGNMENT,
  LAND_BRAKE,
} from "./driftTuning";
import type { DriftField } from "./driftState";

/** Switches the field into its glide-home phase. Idempotent. */
export function beginDriftLanding(field: DriftField) {
  if (field.phase === "landing" || field.phase === "landed") return;
  field.phase = "landing";
  field.grabIndex = -1;
}

export function stepLanding(field: DriftField, dt: number) {
  let settled = true;
  for (const leaf of field.leaves) {
    const glide = 1 - Math.exp(-DRIFT_LAND_RATE * leaf.landRate * dt);
    leaf.x += (leaf.homeX - leaf.x) * glide;
    leaf.y += (leaf.homeY - leaf.y) * glide;
    leaf.z += (leaf.homeZ - leaf.z) * glide;
    const brake = Math.exp(-LAND_BRAKE * dt);
    leaf.vx *= brake;
    leaf.vy *= brake;
    leaf.vz *= brake;
    leaf.wx *= brake;
    leaf.wy *= brake;
    leaf.wz *= brake;
    // Shortest-path nlerp toward the home orientation. Steps are small, so
    // normalized lerp tracks slerp indistinguishably and stays branch-cheap.
    let dot =
      leaf.qx * leaf.homeQX +
      leaf.qy * leaf.homeQY +
      leaf.qz * leaf.homeQZ +
      leaf.qw * leaf.homeQW;
    const sign = dot < 0 ? -1 : 1;
    dot *= sign;
    leaf.qx += (leaf.homeQX * sign - leaf.qx) * glide;
    leaf.qy += (leaf.homeQY * sign - leaf.qy) * glide;
    leaf.qz += (leaf.homeQZ * sign - leaf.qz) * glide;
    leaf.qw += (leaf.homeQW * sign - leaf.qw) * glide;
    const norm = Math.hypot(leaf.qx, leaf.qy, leaf.qz, leaf.qw);
    leaf.qx /= norm;
    leaf.qy /= norm;
    leaf.qz /= norm;
    leaf.qw /= norm;
    leaf.release = Math.max(0, leaf.release - dt / DRIFT_RELEASE_SECONDS);

    const distance = Math.hypot(
      leaf.x - leaf.homeX,
      leaf.y - leaf.homeY,
      leaf.z - leaf.homeZ,
    );
    const speed = Math.hypot(leaf.vx, leaf.vy, leaf.vz);
    const spin = Math.hypot(leaf.wx, leaf.wy, leaf.wz);
    if (
      distance > DRIFT_LAND_DISTANCE ||
      speed > DRIFT_LAND_SPEED ||
      spin > DRIFT_LAND_SPIN ||
      dot < LAND_ALIGNMENT
    ) {
      settled = false;
    }
  }
  if (settled) {
    for (const leaf of field.leaves) {
      leaf.x = leaf.homeX;
      leaf.y = leaf.homeY;
      leaf.z = leaf.homeZ;
      leaf.qx = leaf.homeQX;
      leaf.qy = leaf.homeQY;
      leaf.qz = leaf.homeQZ;
      leaf.qw = leaf.homeQW;
      leaf.vx = 0;
      leaf.vy = 0;
      leaf.vz = 0;
      leaf.wx = 0;
      leaf.wy = 0;
      leaf.wz = 0;
      leaf.release = 0;
    }
    field.phase = "landed";
  }
}
