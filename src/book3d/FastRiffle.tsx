/* Several pages at once: light leaves that go over together. A jump sends them
   in one burst, and each quick press sends one more after the leaf before it. */

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { isMovingCoverSheet } from "@/magazine/coverHologram";
import { SPREADS } from "@/magazine/folio";
import {
  riffleDuration,
  riffleLaunches,
  riffleLeafCompletion,
  riffleLeafProgress,
  type RiffleTransition,
} from "@/magazine/riffle";
import { LEAF_DEPTH_GAP, leafSurface } from "./bend";
import type { BookMotion } from "./bookMotion";
import { updateCoverHologramMaterial } from "./coverHologramMaterial";
import { paperGleamActivity } from "./paperMaterial";
import { pageKey } from "./pageTextures";
import { sheetOutline } from "./sheetOutline";
import { useStillCoverHologramMaterial } from "./useCoverFoil";
import { setPaperMaterialActivity, usePageMaterial } from "./usePageMaterial";

const FAST_LEAF_SEGMENTS = 16;
const FAST_LEAF_ROWS = 8;
const LAST_SHEET = SPREADS.length - 2;
/** A slot for each leaf of the issue: quick presses can have them all up. */
const FAST_RIFFLE_SLOTS = Array.from(
  { length: SPREADS.length - 1 },
  (_, ordinal) => ordinal,
);

interface PacketTiming {
  from: number | null;
  direction: 1 | -1;
  clock: number;
  /** When each leaf takes off, on that clock. */
  launches: number[];
  landed: boolean;
}

const newPacket = (from: number | null, direction: 1 | -1 = 1): PacketTiming => ({
  from,
  direction,
  clock: 0,
  launches: [],
  landed: false,
});

interface FastLeafProps {
  sheet: number | null;
  ordinal: number;
  count: number;
  direction: 1 | -1;
  timing: { current: PacketTiming };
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
  timing,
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

  const group = useRef<THREE.Group>(null);

  useFrame(() => {
    const { clock, launches } = timing.current;
    const launch = launches[ordinal];
    if (sheet === null || launch === undefined) return;
    // Down, with the next leaf down on top of it, a leaf is out of sight.
    const next = launches[ordinal + 1];
    const covered = next !== undefined && riffleLeafCompletion(clock, next) === 1;
    if (group.current) group.current.visible = !covered;
    if (covered) return;
    const completion = riffleLeafCompletion(clock, launch);
    const progress = riffleLeafProgress(clock, launch, direction);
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
    const zOffset = 0.4 + depth * LEAF_DEPTH_GAP;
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
    <group ref={group} visible={sheet !== null}>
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
  onComplete: (to: number) => void;
}

/**
 * A fixed pool of slots avoids allocating page materials and mirrored texture
 * clones on every jump. One clock times the whole packet, and keeps running
 * when a leaf joins it.
 */
export function FastRiffle({
  transition,
  motion,
  paperBump,
  pw,
  ph,
  onComplete,
}: FastRiffleProps) {
  const timing = useRef<PacketTiming>(newPacket(null));

  useLayoutEffect(() => {
    if (transition === null) {
      timing.current = newPacket(null);
      motion.riffleProgress = 0;
      motion.frontTurn = null;
      motion.backTurn = null;
      return;
    }
    // The canvas can skip the moment between two packets, so a new one is told
    // by where it starts, not by the rest before it.
    const { from, direction, visibleSheets } = transition;
    const last = timing.current;
    const joined = last.from === from && last.direction === direction;
    const packet = joined ? last : newPacket(from, direction);
    timing.current = {
      ...packet,
      launches: riffleLaunches(packet.launches, visibleSheets.length, packet.clock),
      landed: false,
    };
  }, [motion, transition]);

  useFrame((_, rawDt) => {
    const packet = timing.current;
    if (transition === null || packet.landed) return;
    const { visibleSheets, direction, to } = transition;
    const duration = riffleDuration(packet.launches);
    packet.clock = Math.min(duration, packet.clock + Math.min(rawDt, 0.1));
    motion.riffleProgress = duration === 0 ? 1 : packet.clock / duration;
    const turnOf = (sheet: number) => {
      const launch = packet.launches[visibleSheets.indexOf(sheet)];
      return launch === undefined
        ? null
        : riffleLeafProgress(packet.clock, launch, direction);
    };
    motion.frontTurn = turnOf(0);
    motion.backTurn = turnOf(LAST_SHEET);
    if (packet.clock >= duration) {
      packet.landed = true;
      onComplete(to);
    }
    // Ahead of the leaves and the book, which read this clock.
  }, -1);

  return (
    <>
      {FAST_RIFFLE_SLOTS.map((ordinal) => (
        <FastLeaf
          key={ordinal}
          sheet={transition?.visibleSheets[ordinal] ?? null}
          ordinal={ordinal}
          count={transition?.visibleSheets.length ?? 0}
          direction={transition?.direction ?? 1}
          timing={timing}
          motion={motion}
          paperBump={paperBump}
          pw={pw}
          ph={ph}
        />
      ))}
    </>
  );
}
