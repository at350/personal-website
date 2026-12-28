import { useEffect, useMemo, useReducer, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { onTexturesChanged } from "@/book3d/pageTextures";
import { getPageTexture } from "@/book3d/pageTextureStore";
import type { IgnitePointerState } from "./types";
import { IgniteAtmosphere } from "./IgniteAtmosphere";
import { IgniteDebris } from "./IgniteDebris";
import {
  advanceBurnField,
  burnProgress,
  igniteBurnField,
  measureBurnDepthRange,
  writeBurnTexture,
} from "./burnField";
import {
  completeReducedMotionField,
  makeBurnSimulation,
  shouldRefreshBurnTexture,
} from "./burnSimulation";
import {
  createBurnPagePlan,
  IGNITE_LAYER_GAP,
  IGNITE_TOTAL_LEAVES,
  resolveBurnPageVisibility,
  type BurnPagePlanEntry,
} from "./burnStack";
import { useBurnDepthMaterial, useBurnPageMaterial } from "./useBurnMaterials";

const TABLE_Z = -IGNITE_TOTAL_LEAVES * IGNITE_LAYER_GAP - 2;
export const IGNITE_PAGE_SEGMENTS_X = 96;
export const IGNITE_PAGE_SEGMENTS_Y = 128;
/** Seconds the last smoke needs to clear. IgniteAtmosphere stops its gas after
    seven, and by then none of it is thick enough to show. */
const SMOKE_CLEARS = 8;

interface IgniteBookProps {
  currentSpread: number;
  pointer: IgnitePointerState;
  pw: number;
  ph: number;
  reducedMotion: boolean;
  /** Set each frame: whether anything here moves, and must be drawn again. */
  alive: RefObject<boolean>;
  onIgnition?: () => void;
  onProgress?: (progress: number) => void;
  onComplete?: () => void;
}

function useCachedPageTexture(key: string) {
  const [, refresh] = useReducer((revision: number) => revision + 1, 0);
  useEffect(() => onTexturesChanged(refresh), []);
  return getPageTexture(key);
}

function BurnPage({
  entry,
  geometry,
  pageSize,
  burnMap,
  maxLayers,
  registerMesh,
}: {
  entry: BurnPagePlanEntry;
  geometry: THREE.PlaneGeometry;
  pageSize: readonly [number, number];
  burnMap: THREE.DataTexture;
  maxLayers: number;
  registerMesh: (
    side: "left" | "right",
    layer: number,
    mesh: THREE.Mesh | null,
  ) => void;
}) {
  const [pw, ph] = pageSize;
  const source = useCachedPageTexture(entry.textureKey);
  const material = useBurnPageMaterial(
    source,
    burnMap,
    entry.side,
    entry.layer,
    maxLayers,
    pw,
    ph,
  );
  const depthMaterial = useBurnDepthMaterial(
    burnMap,
    entry.side,
    entry.layer,
    maxLayers,
  );
  return (
    <mesh
      ref={(mesh) => registerMesh(entry.side, entry.layer, mesh)}
      geometry={geometry}
      material={material}
      customDepthMaterial={depthMaterial}
      position={[
        entry.side === "left" ? -pw / 2 : pw / 2,
        0,
        -entry.layer * IGNITE_LAYER_GAP,
      ]}
      renderOrder={Math.max(1, 30 - entry.layer)}
      castShadow
      receiveShadow
    />
  );
}

export function IgniteBook({
  currentSpread,
  pointer,
  pw,
  ph,
  reducedMotion,
  alive,
  onIgnition,
  onProgress,
  onComplete,
}: IgniteBookProps) {
  const plan = useMemo(
    () => createBurnPagePlan(currentSpread),
    [currentSpread],
  );
  const simulation = useMemo(
    () => makeBurnSimulation(currentSpread, plan.left.length, plan.right.length),
    [currentSpread, plan.left.length, plan.right.length],
  );
  const pageGeometry = useMemo(
    () => new THREE.PlaneGeometry(
      pw,
      ph,
      IGNITE_PAGE_SEGMENTS_X,
      IGNITE_PAGE_SEGMENTS_Y,
    ),
    [ph, pw],
  );
  const pageSize = useMemo(() => [pw, ph] as const, [ph, pw]);

  const accumulator = useRef(0);
  const previousPointer = useRef({ u: pointer.u, v: pointer.v, inside: false });
  const reportedIgnition = useRef(false);
  const reportedComplete = useRef(false);
  const reportedProgress = useRef(0);
  const finalTextureRefreshDone = useRef(false);
  const smokeLeft = useRef(SMOKE_CLEARS);
  const pageMeshes = useRef(new Map<string, THREE.Mesh>());
  const registerMesh = useMemo(
    () =>
      (side: "left" | "right", layer: number, mesh: THREE.Mesh | null) => {
        const key = `${side}:${layer}`;
        if (mesh) pageMeshes.current.set(key, mesh);
        else pageMeshes.current.delete(key);
      },
    [],
  );

  useEffect(
    () => () => {
      simulation.texture.dispose();
    },
    [simulation],
  );
  useEffect(() => () => pageGeometry.dispose(), [pageGeometry]);

  // R3F render loops are intentionally imperative. React never reads this
  // GPU/typed-array state; mutating it avoids 30 React renders every second.
  // eslint-disable-next-line react-hooks/immutability
  useFrame((_, rawDt) => {
    const field = simulation.field;

    let touchedThisFrame = false;
    if (pointer.inside && !field.complete) {
      const prior = previousPointer.current;
      const travel = prior.inside
        ? Math.hypot(pointer.u - prior.u, pointer.v - prior.v)
        : 0;
      const samples = Math.min(10, Math.max(1, Math.ceil(travel / 0.018)));
      for (let sample = 1; sample <= samples; sample += 1) {
        const mix = sample / samples;
        const u = prior.inside
          ? prior.u + (pointer.u - prior.u) * mix
          : pointer.u;
        const v = prior.inside
          ? prior.v + (pointer.v - prior.v) * mix
          : pointer.v;
        touchedThisFrame =
          igniteBurnField(
            field,
            u,
            v,
            pointer.pressed ? 0.052 : 0.032,
            pointer.pressed ? 1.32 : 0.92,
          ) || touchedThisFrame;
      }
      if (touchedThisFrame && reducedMotion) completeReducedMotionField(field);
    }
    previousPointer.current = {
      u: pointer.u,
      v: pointer.v,
      inside: pointer.inside,
    };

    let steps = 0;
    if (field.ignited && !field.complete && !reducedMotion) {
      const advanced = advanceBurnField(field, rawDt, accumulator.current);
      accumulator.current = advanced.accumulator;
      steps = advanced.steps;
    }

    if (field.caught && !reportedIgnition.current) {
      reportedIgnition.current = true;
      onIgnition?.();
    }

    if (
      field.ignited &&
      shouldRefreshBurnTexture(
        steps,
        touchedThisFrame,
        field.complete,
        finalTextureRefreshDone.current,
      )
    ) {
      if (field.complete) finalTextureRefreshDone.current = true;
      if (writeBurnTexture(field, simulation.bytes)) {
        // eslint-disable-next-line react-hooks/immutability -- R3F owns this upload flag.
        simulation.texture.needsUpdate = true;
      }

      // Reuse the same 30 Hz cadence to skip meshes the fire cannot reach yet
      // and leaves it has entirely consumed.
      const range = measureBurnDepthRange(field);
      for (const [key, mesh] of pageMeshes.current) {
        const [side, layerText] = key.split(":");
        const layer = Number(layerText);
        const maxDepth = side === "left" ? range.leftMax : range.rightMax;
        const minDepth = side === "left" ? range.leftMin : range.rightMin;
        // eslint-disable-next-line react-hooks/immutability -- R3F owns mesh flags.
        mesh.visible = resolveBurnPageVisibility(layer, maxDepth, minDepth);
      }
    }

    if (field.complete) smokeLeft.current -= rawDt;
    // eslint-disable-next-line react-hooks/immutability -- the draw reads it this frame.
    alive.current = field.ignited && smokeLeft.current > 0;

    const progress = burnProgress(field);
    if (
      progress >= reportedProgress.current + 0.025 ||
      (field.complete && reportedProgress.current < 1)
    ) {
      reportedProgress.current = field.complete ? 1 : progress;
      onProgress?.(reportedProgress.current);
    }

    if (field.complete && !reportedComplete.current) {
      reportedComplete.current = true;
      onComplete?.();
    }
  });

  const pages = [...plan.left, ...plan.right];
  return (
    <>
      {pages.map((entry) => (
        <BurnPage
          key={`${entry.side}:${entry.layer}:${entry.textureKey}`}
          entry={entry}
          geometry={pageGeometry}
          pageSize={pageSize}
          burnMap={simulation.texture}
          maxLayers={simulation.field.maxLayers}
          registerMesh={registerMesh}
        />
      ))}
      {!reducedMotion ? (
        <>
          <IgniteAtmosphere
            field={simulation.field}
            pw={pw}
            ph={ph}
            reducedMotion={reducedMotion}
          />
          <IgniteDebris
            field={simulation.field}
            burnMap={simulation.texture}
            pw={pw}
            ph={ph}
            tableZ={TABLE_Z}
            layerGap={IGNITE_LAYER_GAP}
            reducedMotion={reducedMotion}
          />
        </>
      ) : null}
    </>
  );
}
