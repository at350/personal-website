/* The fire's own state for one opening of the book, and the texture that takes
   it to the GPU. */
import * as THREE from "three";
import { createBurnField, writeBurnTexture, type BurnField } from "./burnField";

export const FIELD_W = 192;
export const FIELD_H = 128;

/**
 * Whether the CPU should refilter, upsample, and upload the burn texture this
 * frame. The simulation advances at a fixed 30 Hz; regenerating the visual
 * field on frames where nothing stepped only burned main-thread time. One
 * final refresh after completion captures the terminal all-ash state.
 */
export function shouldRefreshBurnTexture(
  steps: number,
  touched: boolean,
  complete: boolean,
  finalRefreshDone: boolean,
) {
  if (complete) return !finalRefreshDone;
  return steps > 0 || touched;
}

export function completeReducedMotionField(field: BurnField) {
  for (let index = 0; index < field.burn.length; index += 1) {
    field.burn[index] = field.capacity[index] ?? 0;
    field.surface[index] = field.capacity[index] ? 1 : 0;
    field.surfaceSeed[index] = field.capacity[index] ? 1 : 0;
    field.nextSurfaceSeed[index] = field.surfaceSeed[index] ?? 0;
    field.heat[index] = 0;
  }
  field.burnedFuel = field.totalFuel;
  field.maximumHeat = 0;
  field.caught = true;
  field.complete = true;
}

interface BurnSimulation {
  field: BurnField;
  bytes: Uint8Array;
  texture: THREE.DataTexture;
}

export function makeBurnSimulation(
  currentSpread: number,
  leftCount: number,
  rightCount: number,
): BurnSimulation {
  const field = createBurnField({
    width: FIELD_W,
    height: FIELD_H,
    leftLayers: leftCount,
    rightLayers: rightCount,
    seed: 0x1a71a1 + currentSpread * 4099,
  });
  const bytes = new Uint8Array(FIELD_W * FIELD_H * 4);
  writeBurnTexture(field, bytes);
  // The GPU reconstructs the smooth display field itself, so the upload is
  // the raw simulation grid: a quarter of the bytes of the old CPU-expanded
  // texture, refreshed only when a fixed step actually ran.
  const texture = new THREE.DataTexture(
    bytes,
    FIELD_W,
    FIELD_H,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { field, bytes, texture };
}
