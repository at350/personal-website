/* Which printed page each sheet of the burning book carries, and when a sheet
   needs to be drawn at all. */
import * as THREE from "three";
import { SPREADS } from "@/magazine/folio";
import { pageKey } from "@/book3d/pageTextures";

export const IGNITE_TOTAL_LEAVES = SPREADS.length - 1;
// World units are CSS pixels. Sixty thousandths of a pixel separates sheets
// enough for deterministic depth ordering without turning the cut into a
// visible stepped bowl.
export const IGNITE_LAYER_GAP = 0.06;

export interface BurnPagePlanEntry {
  textureKey: string;
  side: "left" | "right";
  layer: number;
  spread: number;
}

export interface BurnPagePlan {
  left: BurnPagePlanEntry[];
  right: BurnPagePlanEntry[];
}

/**
 * Maps every physical leaf in the current book pose to its actual facing page.
 * The first entry on each side is exposed; subsequent entries are ordered
 * downward through the stack and are revealed by local combustion depth.
 */
export function createBurnPagePlan(
  currentSpread: number,
  totalLeaves = IGNITE_TOTAL_LEAVES,
): BurnPagePlan {
  const safeTotal = Math.max(0, Math.floor(totalLeaves));
  const safeSpread = THREE.MathUtils.clamp(
    Math.floor(currentSpread),
    0,
    safeTotal,
  );
  const left = Array.from({ length: safeSpread }, (_, layer) => {
    const spread = safeSpread - layer;
    return {
      textureKey: pageKey(spread, "verso"),
      side: "left" as const,
      layer,
      spread,
    };
  });
  const right = Array.from(
    { length: safeTotal - safeSpread },
    (_, layer) => {
      const spread = safeSpread + layer;
      return {
        textureKey: pageKey(spread, "recto"),
        side: "right" as const,
        layer,
        spread,
      };
    },
  );
  return { left, right };
}

/**
 * Whether one physical leaf needs rendering given the per-side consumed-depth
 * extrema. A leaf is skipped while everything above it is still intact
 * (nothing can expose it) and again once its whole half has burned through it.
 */
export function resolveBurnPageVisibility(
  layer: number,
  maxDepth: number,
  minDepth: number,
) {
  const safeLayer = Math.max(0, Math.floor(layer));
  if (safeLayer > 0 && maxDepth < safeLayer - 0.72) return false;
  return minDepth < safeLayer + 0.999;
}
