/* The rules of the burning paper's shader, written again on the CPU so tests can
   hold them to numbers. burnPaperShader.ts draws by its own copy: a change to
   one belongs in the other. */
import * as THREE from "three";

/** Mirrors the shader's page-indexed phase contract for focused tests. */
export function resolveBurnLayerPhase(
  surface: number,
  physicalBurnDepth: number,
  layer: number,
) {
  const safeLayer = Math.max(0, Math.floor(layer));
  if (safeLayer === 0) return THREE.MathUtils.clamp(surface, 0, 1);
  return THREE.MathUtils.clamp(physicalBurnDepth - safeLayer, 0, 1);
}

const smoothstep = (minimum: number, maximum: number, value: number) => {
  const progress = THREE.MathUtils.clamp(
    (value - minimum) / Math.max(1e-6, maximum - minimum),
    0,
    1,
  );
  return progress * progress * (3 - 2 * progress);
};

/**
 * Nominal exposure of a sheet through the locally perforated sheet above it.
 * Layer-specific shader noise perturbs the threshold, but never the ordering.
 */
export function resolvePreviousLayerExposure(
  surface: number,
  physicalBurnDepth: number,
  layer: number,
) {
  const safeLayer = Math.max(0, Math.floor(layer));
  if (safeLayer === 0) return 0;
  const previousLayer = safeLayer - 1;
  const previousPhase = resolveBurnLayerPhase(
    surface,
    physicalBurnDepth,
    previousLayer,
  );
  const threshold = previousLayer === 0 ? 0.335 : 0.54;
  return smoothstep(threshold - 0.014, threshold + 0.014, previousPhase);
}

/** Texture-preserving discoloration envelope for the newly exposed sheet. */
export function resolveUnderlayerDiscoloration(
  surface: number,
  physicalBurnDepth: number,
  heat: number,
  layer: number,
) {
  const safeLayer = Math.max(0, Math.floor(layer));
  const exposure = resolvePreviousLayerExposure(
    surface,
    physicalBurnDepth,
    safeLayer,
  );
  if (exposure === 0) return 0;
  const exposureAge = THREE.MathUtils.clamp(
    physicalBurnDepth - Math.max(0, safeLayer - 1),
    0,
    1,
  );
  return exposure * THREE.MathUtils.clamp(
    0.1 + exposureAge * 0.055 + THREE.MathUtils.clamp(heat, 0, 1) * 0.035,
    0.1,
    0.19,
  );
}

/**
 * CPU mirror of the vertex curl gate. Curl exists only on intact, heated
 * fibres beside this sheet's own opening; consumed or not-yet-active leaves
 * remain flat, preventing the repeated nested bowls seen in earlier passes.
 */
export function resolvePaperCurl(
  centerPhase: number,
  neighbourPhase: number,
  threshold: number,
  heat: number,
  physicalBurnDepth: number,
  layer: number,
  variation = 0.5,
) {
  const centerHole = smoothstep(
    threshold - 0.025,
    threshold + 0.025,
    centerPhase,
  );
  const neighbourHole = smoothstep(
    threshold - 0.035,
    threshold + 0.02,
    neighbourPhase,
  );
  const activeLayer = 1 - smoothstep(
    0.78,
    1.04,
    physicalBurnDepth - Math.max(0, Math.floor(layer)),
  );
  const hot = smoothstep(0.18, 0.58, heat);
  const edge = (1 - centerHole) * neighbourHole;
  return THREE.MathUtils.clamp(
    edge * hot * activeLayer * (0.58 + THREE.MathUtils.clamp(variation, 0, 1) * 0.42),
    0,
    1,
  );
}
