/* Moves the book as a whole, once a frame: how it stands and tilts, where it
   sits while a cover opens, and how near the paper is to the live page. */

import { useRef, type RefObject } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { coverHologramTiltEnvelope } from "@/magazine/coverHologram";
import { SPREADS } from "@/magazine/folio";
import type { RiffleTransition } from "@/magazine/riffle";
import type { BookMotion } from "./bookMotion";
import { bookPoseAngles, bookRestingShift } from "./bookPose";
import { bookPaperFootprint, solveProjectedPaperShift } from "./bookProjection";
import { handoffOpacity } from "./handoff";
import { stepTurn } from "./turnSpring";

const POSE_DROP = 0.994; // posed book sits a breath smaller — object, not page

export function useBookMovement(
  group: RefObject<THREE.Group | null>,
  motion: BookMotion,
  riffle: RiffleTransition | null,
  pw: number,
  ph: number,
): void {
  const clockRef = useRef(0);
  const camera = useThree((state) => state.camera);

  // Explicit frame order keeps every channel causal in the same rendered
  // frame: spring (-2) -> deformed leaf bounds (-1) -> book transform (0).
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    clockRef.current += dt;
    stepTurn(motion, dt);
  }, -2);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const g = group.current;
    if (!g) return;

    const restingShift = bookRestingShift(
      motion.current,
      SPREADS.length,
      pw,
    );
    const turning = motion.leaf !== null || riffle !== null;

    // One continuous pose channel: 0 = display stance, 1 = flat reading.
    // Everything derives from it, so no transition can ever pop.
    motion.pose = THREE.MathUtils.damp(motion.pose, motion.poseTarget, 5.2, dt);
    const posed = 1 - motion.pose;
    const foilTiltTarget = coverHologramTiltEnvelope(
      motion.pointerActive,
      motion.pose,
    );
    motion.foilTilt = THREE.MathUtils.damp(
      motion.foilTilt,
      foilTiltTarget,
      14,
      dt,
    );
    if (foilTiltTarget === 0 && motion.foilTilt < 0.002) motion.foilTilt = 0;
    if (foilTiltTarget === 1 && motion.foilTilt > 0.998) motion.foilTilt = 1;

    const airborne =
      riffle !== null
        ? Math.sin(motion.riffleProgress * Math.PI)
        : motion.leaf !== null
          ? Math.sin(motion.progress * Math.PI)
          : 0;
    const idle = posed * 0.5 + airborne * 0.2;
    const breatheY = Math.sin(clockRef.current * 0.55) * 4 * idle;
    const breatheR = Math.sin(clockRef.current * 0.38) * 0.012 * idle;

    g.position.y = THREE.MathUtils.damp(g.position.y, breatheY, 2.4, dt);

    const rotation = bookPoseAngles({
      posed,
      pointerX: turning ? motion.turnPointerX : motion.pointerX,
      pointerY: turning ? motion.turnPointerY : motion.pointerY,
      pointerActive: turning
        ? motion.turnPointerActive
        : motion.pointerActive,
      airborne,
      breathe: breatheR,
    });
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, rotation.pitch, 6, dt);
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, rotation.yaw, 6, dt);
    const scale = 1 - (1 - POSE_DROP) * posed;
    g.scale.setScalar(THREE.MathUtils.damp(g.scale.x, scale, 6, dt));

    // A cover changes the visible footprint from one page to two (or back
    // again). Center the actual projected silhouette so curl and perspective
    // cannot postpone a chunk of the chassis motion until after visual landing.
    const centred = (spread: number, leaf: number | null) =>
      solveProjectedPaperShift(
        g,
        camera,
        bookPaperFootprint({
          currentSpread: spread,
          activeCoverSheet: leaf,
          activeVertices: leaf === null ? null : motion.coverVertices,
          totalSpreads: SPREADS.length,
          pageWidth: pw,
          pageHeight: ph,
        }),
        g.position.x,
      );
    /** A cover among light leaves moves the center by as much as it is over. */
    const riffleShift = () => {
      const open = motion.leaf === null ? 1 : motion.current;
      let shift = centred(open, motion.leaf);
      if (motion.frontTurn !== null) {
        shift = THREE.MathUtils.lerp(centred(0, null), shift, motion.frontTurn);
      }
      if (motion.backTurn !== null) {
        shift = THREE.MathUtils.lerp(
          shift,
          centred(SPREADS.length - 1, null),
          motion.backTurn,
        );
      }
      return shift;
    };
    const flatReading = motion.pose > 1 - 1e-4;
    const projectedShift =
      riffle === null ? centred(motion.current, motion.leaf) : riffleShift();
    const projectedRestingShift =
      riffle === null && motion.leaf === null ? projectedShift : restingShift;
    // At rest, retain the exact historical local-space endpoints once the pose
    // is flat. This keeps the DOM overlay and pointer zones on their canonical
    // centers while still solving perspective continuously during approach.
    const resolvedShift =
      !turning && flatReading
        ? restingShift
        : projectedShift;
    g.position.x = resolvedShift;
    motion.shift = g.position.x;
    motion.handoff = handoffOpacity({
      turning,
      rotationError: Math.max(Math.abs(g.rotation.x), Math.abs(g.rotation.y)),
      scaleError: Math.abs(1 - g.scale.x),
      shiftError: Math.abs(g.position.x - projectedRestingShift),
    });
    motion.onPose?.(motion.pose, motion.handoff);
  });
}
