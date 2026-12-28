/* The leaf in the reader's hand, or on its way over: a sheet of paper that is
   solved every frame, printed on both sides. */

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { isMovingCoverSheet } from "@/magazine/coverHologram";
import { SPREADS } from "@/magazine/folio";
import { LEAF_ROWS, LEAF_SEGMENTS, leafSurface } from "./bend";
import type { BookMotion } from "./bookMotion";
import { isBoundaryCoverSheet } from "./bookProjection";
import { fadeSettlingActivity, paperGleamActivity } from "./paperMaterial";
import { PaperSheet } from "./paperPhysics";
import { pageKey } from "./pageTextures";
import { SETTLE_HOLD_MAX } from "./settle";
import { sheetOutline } from "./sheetOutline";
import { useCoverHologramMaterial } from "./useCoverFoil";
import { setPaperMaterialActivity, usePageMaterial } from "./usePageMaterial";

export function TurningLeaf({
  sheet,
  motion,
  pw,
  ph,
  paperBump,
}: {
  /** Committed engine sheet. Mounting must follow React state, not the
      mutable motion mirror: a render that catches the mirror mid-update can
      unmount the leaf while the landing stack is still computed hidden, and
      at the cover/back boundary nothing sits beneath — the page flashes the
      gray void for a frame. Props are commit-consistent; refs are not. */
  sheet: number | null;
  motion: BookMotion;
  pw: number;
  ph: number;
  paperBump: THREE.Texture;
}) {
  const mesh = useRef<THREE.Mesh>(null);
  const backMesh = useRef<THREE.Mesh>(null);
  const frontKey = sheet !== null ? pageKey(sheet, "recto") : null;
  const backKey = sheet !== null ? pageKey(sheet + 1, "verso") : null;
  const frontMat = usePageMaterial(frontKey, false, paperBump);
  const backMat = usePageMaterial(backKey, true, paperBump, THREE.BackSide);
  const hologramMat = useCoverHologramMaterial(motion);

  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(pw, ph, LEAF_SEGMENTS, LEAF_ROWS);
    return g;
  }, [pw, ph]);
  const outlineGeometry = useMemo(
    () => sheetOutline(geometry, LEAF_SEGMENTS, LEAF_ROWS),
    [geometry],
  );
  const paperSheet = useMemo(
    () => new PaperSheet(pw, ph, LEAF_SEGMENTS, LEAF_ROWS),
    [ph, pw],
  );
  const activeLeaf = useRef<number | null>(null);

  useFrame((_, rawDt) => {
    if (sheet === null || motion.leaf === null) {
      activeLeaf.current = null;
      motion.coverVertices = null;
      return;
    }
    const g = geometry;
    const target = leafSurface(
      motion.progress,
      pw,
      ph,
      motion.velocity,
      motion.grabY,
      motion.turnDirection,
    );
    if (activeLeaf.current !== motion.leaf) {
      paperSheet.reset(target);
      activeLeaf.current = motion.leaf;
    }
    const vertices = paperSheet.step(target, {
      dt: rawDt,
      dragging: motion.dragging,
      grabY: motion.grabY,
      handleOffsetY: motion.grabOffsetY,
      velocity: motion.velocity,
    });
    const boundaryCover = isBoundaryCoverSheet(motion.leaf, SPREADS.length);
    motion.coverVertices = boundaryCover ? vertices : null;
    motion.sheetEnergy = paperSheet.motionEnergy();
    // Once the gate fires the page is down, whatever residual energy the hold
    // cap accepted — remove the physical accent and show the canonical texture.
    const motionActivity = paperGleamActivity(motion.progress, motion.sheetEnergy);
    const activity = motion.swapReady
      ? 0
      : fadeSettlingActivity(
          motionActivity,
          motion.settleHold,
          SETTLE_HOLD_MAX,
        );
    setPaperMaterialActivity(frontMat, activity);
    setPaperMaterialActivity(backMat, activity);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let index = 0; index < vertices.length; index += 1) {
      const vertex = vertices[index]!;
      pos.setXYZ(index, vertex.x, vertex.y, vertex.z + 0.4);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
  }, -1);

  if (sheet === null) return null;
  return (
    <group>
      <mesh ref={mesh} geometry={geometry} material={frontMat} castShadow receiveShadow />
      <mesh ref={backMesh} geometry={geometry} material={backMat} castShadow receiveShadow />
      {isMovingCoverSheet(sheet) ? (
        <mesh
          geometry={geometry}
          material={hologramMat}
          renderOrder={3}
        />
      ) : null}
      <lineLoop geometry={outlineGeometry} renderOrder={4}>
        <lineBasicMaterial
          color="#c9c8c3"
          transparent
          opacity={0.7}
          depthWrite={false}
          toneMapped={false}
        />
      </lineLoop>
    </group>
  );
}
