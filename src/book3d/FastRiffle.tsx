/* A jump across several spreads: a few light leaves that go over together. */

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { isMovingCoverSheet } from "@/magazine/coverHologram";
import {
  RIFFLE_VISIBLE_MAX,
  riffleDuration,
  riffleLeafCompletion,
  riffleLeafProgress,
  type RiffleTransition,
} from "@/magazine/riffle";
import { leafSurface } from "./bend";
import type { BookMotion } from "./bookMotion";
import { updateCoverHologramMaterial } from "./coverHologramMaterial";
import { paperGleamActivity } from "./paperMaterial";
import { pageKey } from "./pageTextures";
import { sheetOutline } from "./sheetOutline";
import { useStillCoverHologramMaterial } from "./useCoverFoil";
import { setPaperMaterialActivity, usePageMaterial } from "./usePageMaterial";

const FAST_LEAF_SEGMENTS = 16;
const FAST_LEAF_ROWS = 8;
const FAST_LEAF_DEPTH_GAP = 0.2;
const FAST_RIFFLE_SLOTS = Array.from(
  { length: RIFFLE_VISIBLE_MAX },
  (_, ordinal) => ordinal,
);

interface FastLeafProps {
  sheet: number | null;
  ordinal: number;
  count: number;
  direction: 1 | -1;
  clock: { current: number };
  motion: BookMotion;
  paperBump: THREE.Texture;
  pw: number;
  ph: number;
}

/** A lightweight page used only in the short, concurrent fast-forward burst. */
function FastLeaf({
  sheet,
  ordinal,
  count,
  direction,
  clock,
  motion,
  paperBump,
  pw,
  ph,
}: FastLeafProps) {
  const frontKey = sheet === null ? null : pageKey(sheet, "recto");
  const backKey = sheet === null ? null : pageKey(sheet + 1, "verso");
  const frontMat = usePageMaterial(frontKey, false, paperBump);
  const backMat = usePageMaterial(backKey, true, paperBump, THREE.BackSide);
  const hologramMat = useStillCoverHologramMaterial();

  const geometry = useMemo(
    () => new THREE.PlaneGeometry(pw, ph, FAST_LEAF_SEGMENTS, FAST_LEAF_ROWS),
    [ph, pw],
  );
  const outlineGeometry = useMemo(
    () => sheetOutline(geometry, FAST_LEAF_SEGMENTS, FAST_LEAF_ROWS),
    [geometry],
  );

  useFrame(() => {
    if (sheet === null) return;
    const completion = riffleLeafCompletion(clock.current, ordinal);
    const progress = riffleLeafProgress(clock.current, ordinal, direction);
    if (isMovingCoverSheet(sheet)) {
      updateCoverHologramMaterial(hologramMat, {
        pointerX: motion.foilPointerX,
        pointerY: motion.foilPointerY,
        progress,
        tilt: motion.foilTilt,
      });
    }
    const velocity = Math.sin(completion * Math.PI) * 2.6;
    const grabY = count <= 1 ? 0 : 0.14 - (ordinal / (count - 1)) * 0.28;
    const vertices = leafSurface(
      progress,
      pw,
      ph,
      velocity,
      grabY,
      direction,
      FAST_LEAF_SEGMENTS,
      FAST_LEAF_ROWS,
    );

    // The first sheet is topmost at launch and the last is topmost at landing.
    // Interpolating that packet order keeps concurrent pages from z-fighting.
    const startDepth = count - ordinal;
    const endDepth = ordinal + 1;
    const depth = THREE.MathUtils.lerp(startDepth, endDepth, completion);
    const zOffset = 0.4 + depth * FAST_LEAF_DEPTH_GAP;
    const positions = geometry.attributes.position as THREE.BufferAttribute;
    for (let index = 0; index < vertices.length; index += 1) {
      const vertex = vertices[index]!;
      positions.setXYZ(index, vertex.x, vertex.y, vertex.z + zOffset);
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();

    const activity = paperGleamActivity(progress, 0);
    setPaperMaterialActivity(frontMat, activity);
    setPaperMaterialActivity(backMat, activity);
  });

  return (
    <group visible={sheet !== null}>
      <mesh geometry={geometry} material={frontMat} castShadow receiveShadow />
      <mesh geometry={geometry} material={backMat} castShadow receiveShadow />
      {isMovingCoverSheet(sheet) ? (
        <mesh geometry={geometry} material={hologramMat} renderOrder={3} />
      ) : null}
      <lineLoop geometry={outlineGeometry} renderOrder={4 + ordinal}>
        <lineBasicMaterial
          color="#c9c8c3"
          transparent
          opacity={0.68}
          depthWrite={false}
          toneMapped={false}
        />
      </lineLoop>
    </group>
  );
}

interface FastRiffleProps {
  transition: RiffleTransition | null;
  motion: BookMotion;
  paperBump: THREE.Texture;
  pw: number;
  ph: number;
  onComplete: () => void;
}

/**
 * A fixed five-slot pool avoids allocating page materials and mirrored texture
 * clones on every jump. One clock launches the visible packet in quick overlap.
 */
export function FastRiffle({
  transition,
  motion,
  paperBump,
  pw,
  ph,
  onComplete,
}: FastRiffleProps) {
  const clock = useRef(0);
  const completed = useRef(false);

  useEffect(() => {
    clock.current = 0;
    completed.current = false;
    motion.riffleProgress = 0;
  }, [motion, transition]);

  useFrame((_, rawDt) => {
    if (transition === null || completed.current) return;
    const duration = riffleDuration(transition.visibleSheets.length);
    clock.current = Math.min(duration, clock.current + Math.min(rawDt, 0.1));
    motion.riffleProgress = duration === 0 ? 1 : clock.current / duration;
    if (clock.current >= duration) {
      completed.current = true;
      onComplete();
    }
  });

  return (
    <>
      {FAST_RIFFLE_SLOTS.map((ordinal) => (
        <FastLeaf
          key={ordinal}
          sheet={transition?.visibleSheets[ordinal] ?? null}
          ordinal={ordinal}
          count={transition?.visibleSheets.length ?? 0}
          direction={transition?.direction ?? 1}
          clock={clock}
          motion={motion}
          paperBump={paperBump}
          pw={pw}
          ph={ph}
        />
      ))}
    </>
  );
}
