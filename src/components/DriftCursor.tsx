import {
  DRIFT_SWIRL_IMPULSE,
  DRIFT_TRAIL_CAPACITY,
  ageDriftTrail,
  burstDriftTrail,
  collectDriftTrail,
  createDriftTrail,
  decayDriftSwirlBoost,
  driftCursorGust,
  driftGustBurst,
  driftSwirlRate,
  resetDriftTrail,
  shedDriftTrail,
} from "@/drift/cursorMotion";
// One source of truth for what counts as a tap: the cursor must not play a
// gust the field will not deliver.
import { DRIFT_TAP_SLOP } from "@/drift/driftTuning";
import {
  WIND_FRAGMENT_SHADER,
  WIND_HALF_EXTENT,
  WIND_VERTEX_SHADER,
} from "@/drift/windCursorShader";
import { useCursorCanvas, type CursorCanvas } from "./useCursorCanvas";
import "@/styles/drift.css";

type WindUniform =
  | "uCenter"
  | "uHalfExtent"
  | "uMotion"
  | "uSpeed"
  | "uSwirl"
  | "uBurstAge"
  | "uPuffs[0]";

const WIND: CursorCanvas<WindUniform> = {
  mode: "drift",
  vertexShader: WIND_VERTEX_SHADER,
  fragmentShader: WIND_FRAGMENT_SHADER,
  uniforms: [
    "uCenter",
    "uHalfExtent",
    "uMotion",
    "uSpeed",
    "uSwirl",
    "uBurstAge",
    "uPuffs[0]",
  ],
  clock: "cursor",
  tapSlop: DRIFT_TAP_SLOP,

  start(pointer) {
    let motionX = 0;
    let motionY = 0;
    let swirlPhase = 0;
    let swirlBoost = 0;
    let burstAge = -1;
    const trail = createDriftTrail();
    const puffData = new Float32Array(DRIFT_TRAIL_CAPACITY * 4);

    return {
      // Shed along the real path, coalesced samples included: a fast flick
      // leaves the same even spacing a slow drag does.
      sampled(x, y) {
        if (pointer.still) return;
        const { speed } = driftCursorGust(pointer.velocityX, pointer.velocityY);
        shedDriftTrail(trail, x, y, speed);
      },

      entered() {
        resetDriftTrail(trail, pointer.x, pointer.y);
      },

      left() {
        motionX = 0;
        motionY = 0;
        burstAge = -1;
        swirlBoost = 0;
        resetDriftTrail(trail, pointer.x, pointer.y);
        trail.seeded = false;
      },

      // The gust fires on release of a TAP, matching the field exactly: a
      // press that travels is a drag carrying a leaf, and playing a burst for
      // it would promise a shove the pages never receive.
      tapped() {
        burstAge = 0;
        // The vortex answers its own gust: it spins up, and throws a ring of
        // air outward that dissipates where it lands.
        swirlBoost = DRIFT_SWIRL_IMPULSE;
        burstDriftTrail(trail, pointer.x, pointer.y);
      },

      step(delta) {
        const gust = driftCursorGust(pointer.velocityX, pointer.velocityY);
        const response = 1 - Math.exp(-delta * 26);
        motionX += (gust.x - motionX) * response;
        motionY += (gust.y - motionY) * response;
        // Integrated orbit phase: the hand's speed and a click's spin-up both
        // bend the rate smoothly instead of jumping the arms.
        swirlBoost = decayDriftSwirlBoost(swirlBoost, delta);
        swirlPhase += driftSwirlRate(gust.speed, swirlBoost) * delta;
        ageDriftTrail(trail, delta);
        if (burstAge >= 0) {
          burstAge += delta;
          // Retire on the shared envelope rather than a second hard-coded
          // lifetime, so the ring's visible life is defined in one place.
          if (driftGustBurst(burstAge).strength < 0.02) burstAge = -1;
        }
      },

      draw(context, uniforms, dpr) {
        const gust = driftCursorGust(pointer.velocityX, pointer.velocityY);
        collectDriftTrail(trail, puffData, pointer.x, pointer.y);

        context.uniform2f(
          uniforms.uCenter,
          pointer.x * dpr,
          (window.innerHeight - pointer.y) * dpr,
        );
        context.uniform1f(uniforms.uHalfExtent, WIND_HALF_EXTENT);
        // The shader's local frame is y-up; directional uploads flip y, or the
        // windsock would lean the wrong way on vertical strokes.
        context.uniform2f(uniforms.uMotion, motionX, -motionY);
        context.uniform1f(uniforms.uSpeed, gust.speed);
        context.uniform1f(uniforms.uSwirl, swirlPhase);
        context.uniform1f(uniforms.uBurstAge, burstAge);
        context.uniform4fv(uniforms["uPuffs[0]"], puffData);
      },
    };
  },
};

/** A whorl of air that leans into the stroke and sheds dissolving parcels
    along the path — Drift's counterpart to the ignite flame cursor. */
export function DriftCursor() {
  const canvasRef = useCursorCanvas(WIND);
  return <canvas ref={canvasRef} className="drift-cursor" aria-hidden="true" />;
}
