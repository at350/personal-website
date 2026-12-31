/* The physical book: page stacks with real thickness, a bending leaf,
   one key light, honest shadows. World units are CSS pixels. */

import { useRef } from "react";
import "./threeCatalogue";
import "./rectAreaLight";
import * as THREE from "three";
import { DriftBook } from "@/drift/DriftBook";
import type { DriftPointerState } from "@/drift/types";
import { IgniteBook } from "@/ignite/IgniteBook";
import type { IgnitePointerState } from "@/ignite/types";
import { isTiltableCoverStack } from "@/magazine/coverHologram";
import { SPREADS } from "@/magazine/folio";
import { riffleStackCounts, type RiffleTransition } from "@/magazine/riffle";
import type { BookMotion } from "./bookMotion";
import { FastRiffle } from "./FastRiffle";
import { LEAF_THICKNESS, PageStack } from "./PageStack";
import { pageKey } from "./pageTextures";
import { RenderOnChange } from "./renderGate";
import { GlossLight, HiddenTicker, Rig } from "./sceneFittings";
import { paperBumpTexture } from "./scenePictures";
import { TiltedCoverHologram } from "./TiltedCoverHologram";
import { TurningLeaf } from "./TurningLeaf";
import { useBookMovement } from "./useBookMovement";

export type { BookMotion } from "./bookMotion";

const TOTAL_LEAVES = SPREADS.length - 1;

interface BookSceneProps {
  motion: BookMotion;
  /** Committed engine state. The scene graph (leaf mount, stack counts and
      visibility) must derive from these props, never from the mutable motion
      mirror, so every React commit is internally consistent. */
  sheet: number | null;
  current: number;
  riffle: RiffleTransition | null;
  pw: number;
  ph: number;
  onRiffleComplete: (to: number) => void;
  /** The book is on the canvas for the first time. */
  onFirstDraw?: () => void;
  ignite?: {
    active: boolean;
    revision: number;
    pointer: IgnitePointerState;
    reducedMotion: boolean;
    onIgnition?: () => void;
    onProgress?: (progress: number) => void;
    onComplete?: () => void;
  };
  drift?: {
    active: boolean;
    revision: number;
    pointer: DriftPointerState;
    /** Resting book shift so the pointer ray lands on the right leaf. */
    shift: number;
    landing: boolean;
    onLoosened?: () => void;
    onLanded?: () => void;
  };
}

export function BookScene({
  motion,
  sheet,
  current,
  riffle,
  pw,
  ph,
  onRiffleComplete,
  onFirstDraw,
  ignite,
  drift,
}: BookSceneProps) {
  const group = useRef<THREE.Group>(null);
  const light = useRef<THREE.DirectionalLight>(null);
  const fireAlive = useRef(false);
  const paperBump = paperBumpTexture();

  useBookMovement(group, motion, riffle, pw, ph);

  // Every leaf in the air is off the stacks, the one before a packet included.
  const span = riffle && {
    from: Math.min(riffle.from, riffle.to, sheet ?? Infinity),
    to: Math.max(riffle.from, riffle.to, sheet === null ? 0 : sheet + 1),
  };
  const riffleStacks = span ? riffleStackCounts(TOTAL_LEAVES, span) : null;
  const leftCount = riffleStacks
    ? riffleStacks.left
    : sheet !== null
      ? sheet
      : current;
  const rightCount = riffleStacks
    ? riffleStacks.right
    : TOTAL_LEAVES - leftCount - (sheet !== null ? 1 : 0);
  const staticLeft = span
    ? span.from
    : sheet !== null
      ? sheet
      : current;
  const staticRight = span
    ? span.to
    : sheet !== null
      ? sheet + 1
      : current;
  const leftTop =
    leftCount === 0 || SPREADS[staticLeft]?.kind === "cover"
      ? null
      : pageKey(staticLeft, "verso");
  const rightTop =
    rightCount === 0 || SPREADS[staticRight]?.kind === "back"
      ? null
      : pageKey(staticRight, "recto");

  return (
    <>
      <Rig ph={ph} />
      <HiddenTicker />
      {/* Drift moves every frame, and Ignite while it burns. The reading book
          mostly rests, as does Ignite before the first flame and after the
          last, and unchanged frames are not redrawn. */}
      <RenderOnChange
        always={Boolean(drift?.active)}
        alive={ignite?.active ? fireAlive : undefined}
        onFirstDraw={onFirstDraw}
      />
      <ambientLight intensity={0.48} />
      <GlossLight pw={pw} ph={ph} />
      <directionalLight
        ref={light}
        position={[-pw * 0.7, ph * 0.9, ph * 1.35]}
        intensity={1.05}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-radius={4}
        shadow-bias={-0.00008}
        shadow-normalBias={0.2}
        shadow-camera-left={-pw * 2}
        shadow-camera-right={pw * 2}
        shadow-camera-top={ph * 1.4}
        shadow-camera-bottom={-ph * 1.4}
        shadow-camera-near={ph * 0.2}
        shadow-camera-far={ph * 4}
      />
      <group ref={group}>
        {ignite?.active ? (
          <IgniteBook
            key={`${current}:${ignite.revision}`}
            currentSpread={current}
            pointer={ignite.pointer}
            pw={pw}
            ph={ph}
            reducedMotion={ignite.reducedMotion}
            alive={fireAlive}
            onIgnition={ignite.onIgnition}
            onProgress={ignite.onProgress}
            onComplete={ignite.onComplete}
          />
        ) : drift?.active ? (
          <DriftBook
            key={`${current}:${drift.revision}`}
            currentSpread={current}
            pointer={drift.pointer}
            pw={pw}
            ph={ph}
            shift={drift.shift}
            paperBump={paperBump}
            landing={drift.landing}
            onLoosened={drift.onLoosened}
            onLanded={drift.onLanded}
          />
        ) : (
          <>
            <PageStack
              side="left"
              count={leftCount}
              topKey={leftTop}
              pw={pw}
              ph={ph}
              paperBump={paperBump}
            />
            <PageStack
              side="right"
              count={rightCount}
              topKey={rightTop}
              pw={pw}
              ph={ph}
              paperBump={paperBump}
            />
            {/* One always-on receiver spanning the whole spread. Per-stack
                receivers used to blink out whenever a side's count hit zero
                mid-turn, taking the flying leaf's shadow with them. */}
            <mesh position={[0, 0, 0.16]} receiveShadow renderOrder={1}>
              <planeGeometry args={[pw * 2, ph]} />
              <shadowMaterial transparent opacity={0.15} depthWrite={false} />
            </mesh>
            <TiltedCoverHologram
              motion={motion}
              pw={pw}
              ph={ph}
              visible={isTiltableCoverStack(current, sheet, riffle !== null)}
            />
            <TurningLeaf
              sheet={sheet}
              followers={riffle?.visibleSheets.length ?? 0}
              motion={motion}
              pw={pw}
              ph={ph}
              paperBump={paperBump}
            />
            <FastRiffle
              transition={riffle}
              motion={motion}
              paperBump={paperBump}
              pw={pw}
              ph={ph}
              onComplete={onRiffleComplete}
            />
          </>
        )}
        {/* The desk: pure shadow on the white void. */}
        <mesh position={[0, 0, -TOTAL_LEAVES * LEAF_THICKNESS - 2]} receiveShadow>
          <planeGeometry args={[pw * 6, ph * 4]} />
          <shadowMaterial opacity={0.13} />
        </mesh>
      </group>
    </>
  );
}
