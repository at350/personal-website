import {
  cursorFlameBottomResponse,
  cursorFlameMotion,
  stepCursorFlameBody,
  type CursorFlameBodyState,
} from "@/ignite/cursorMotion";
import { FLAME_FRAGMENT_SHADER, FLAME_VERTEX_SHADER } from "@/ignite/flameCursorShader";
import { useCursorCanvas, type CursorCanvas } from "./useCursorCanvas";
import "@/styles/ignite.css";

/** The flame stands this far below the point it burns from, in pixels. */
const ANCHOR = 4;
const LONGEST_LAG = 30;

const smoothUnit = (value: number) => {
  const clamped = Math.max(0, Math.min(1, value));
  return clamped * clamped * (3 - 2 * clamped);
};

type FlameUniform =
  | "uCenter"
  | "uMotion"
  | "uSpeed"
  | "uImpulse"
  | "uSmokeRoom"
  | "uAnchor"
  | "uBodyOffset"
  | "uViewportBias"
  | "uBottomPressure";

const FLAME: CursorCanvas<FlameUniform> = {
  mode: "ignite",
  vertexShader: FLAME_VERTEX_SHADER,
  fragmentShader: FLAME_FRAGMENT_SHADER,
  uniforms: [
    "uCenter",
    "uMotion",
    "uSpeed",
    "uImpulse",
    "uSmokeRoom",
    "uAnchor",
    "uBodyOffset",
    "uViewportBias",
    "uBottomPressure",
  ],
  clock: "page",
  pressHolds: true,

  start(pointer) {
    let motionX = 0;
    let motionY = 0;
    let impulse = 0;
    /** The gas, which trails the pointer. It forms where the pointer enters. */
    let plume: CursorFlameBodyState | null = null;

    const formPlume = (): CursorFlameBodyState => ({
      x: pointer.x,
      y: pointer.y,
      velocityX: 0,
      velocityY: 0,
    });

    return {
      sampled(_x, _y, stroke) {
        if (!stroke) return;
        const sampled = cursorFlameMotion(stroke.velocityX, stroke.velocityY);
        // Direction changes are visible on the same input event. The gas
        // body still follows through its separate near-critical response.
        const immediateResponse = Math.max(0.82, stroke.response * 0.78);
        motionX += (sampled.x - motionX) * immediateResponse;
        motionY += (sampled.y - motionY) * immediateResponse;
        impulse = Math.max(impulse, sampled.speed);
      },

      entered() {
        plume = formPlume();
      },

      left() {
        motionX = 0;
        motionY = 0;
        impulse = 0;
        plume = null;
      },

      step(delta) {
        const target = cursorFlameMotion(pointer.velocityX, pointer.velocityY);
        plume = stepCursorFlameBody(plume ?? formPlume(), pointer.x, pointer.y, delta);
        // Directional deformation catches the live velocity quickly while the
        // independently simulated gas body supplies the remaining resistance.
        const deformationResponse = 1 - Math.exp(-delta * 34);
        motionX += (target.x - motionX) * deformationResponse;
        motionY += (target.y - motionY) * deformationResponse;
        impulse *= Math.exp(-delta * 13.0);
      },

      draw(context, uniforms, dpr) {
        const target = cursorFlameMotion(pointer.velocityX, pointer.velocityY);

        // The quad stays registered to the pointer, while shader-local offsets
        // separate its exact contact kernel from the inertial gas body.
        let bodyOffsetX = 0;
        let bodyOffsetY = 0;
        if (plume && !pointer.still) {
          bodyOffsetX = plume.x - pointer.x;
          bodyOffsetY = pointer.y - plume.y;
          const lag = Math.hypot(bodyOffsetX, bodyOffsetY);
          if (lag > LONGEST_LAG) {
            const scale = LONGEST_LAG / lag;
            bodyOffsetX *= scale;
            bodyOffsetY *= scale;
          }
        }

        // Bend the gas mass—not the registered contact—away from hard viewport
        // boundaries. At the top edge the plume rolls below the pointer and its
        // smoke fades; side edges produce an inward horizontal lobe.
        const leftEdge = 1 - smoothUnit((pointer.x - 2) / 70);
        const rightEdge = 1 - smoothUnit((window.innerWidth - pointer.x - 2) / 70);
        const topEdge = 1 - smoothUnit((pointer.y - 2) / 118);
        const bottom = cursorFlameBottomResponse(pointer.y, window.innerHeight);
        // Downward local lag would fight the bottom-edge lift, so progressively
        // erase only that component before adding the upward body pressure.
        if (bodyOffsetY < 0) bodyOffsetY *= 1 - bottom.pressure;

        context.uniform2f(
          uniforms.uCenter,
          pointer.x * dpr,
          (window.innerHeight - (pointer.y + ANCHOR)) * dpr,
        );
        context.uniform2f(uniforms.uMotion, motionX, motionY);
        context.uniform1f(uniforms.uSpeed, target.speed);
        context.uniform1f(uniforms.uImpulse, impulse);
        context.uniform1f(uniforms.uSmokeRoom, 1 - topEdge);
        context.uniform2f(uniforms.uAnchor, 0, ANCHOR);
        context.uniform2f(uniforms.uBodyOffset, bodyOffsetX, bodyOffsetY);
        context.uniform2f(
          uniforms.uViewportBias,
          (leftEdge - rightEdge) * 46,
          -topEdge * 90 + bottom.bodyBiasY,
        );
        context.uniform1f(uniforms.uBottomPressure, bottom.pressure);
      },
    };
  },
};

/** A continuous turbulent flame that bends and stretches with cursor movement. */
export function IgniteCursor() {
  const canvasRef = useCursorCanvas(FLAME);
  return <canvas ref={canvasRef} className="ignite-cursor" aria-hidden="true" />;
}
