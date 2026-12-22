/* The GPU half of the page cache: each captured raster becomes one texture,
   made the first time the scene asks for it. Kept apart from pageTextures.tsx
   so rasterizing the pages never waits for three.js to download. */

import * as THREE from "three";
import { getPageCanvas, onPageCanvasRetired } from "./pageTextures";

const textures = new WeakMap<HTMLCanvasElement, THREE.CanvasTexture>();

export function getPageTexture(key: string): THREE.CanvasTexture | null {
  const canvas = getPageCanvas(key);
  if (!canvas) return null;
  const known = textures.get(canvas);
  if (known) return known;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  textures.set(canvas, texture);
  return texture;
}

onPageCanvasRetired((canvas) => {
  textures.get(canvas)?.dispose();
  textures.delete(canvas);
});
