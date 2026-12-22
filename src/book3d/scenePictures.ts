/* The two pictures the scene draws with besides the pages: the paper's grain
   and the cover foil's mask. A book at rest shows neither (the grain only
   bends the light on moving paper, the foil only appears on a cover that
   tilts or turns), so nothing waits for them: each texture is handed out at
   once and fills in when its file arrives. */

import * as THREE from "three";
import { withBasePath } from "@/lib/basePath";
import { COVER_HOLOGRAM_PATTERN_PATH } from "@/magazine/coverHologram";

/** Half the size of paper-fiber.webp beside it. The grain repeats 5 x 7 across
    a page, so the GPU never samples anything sharper than the original's first
    mip level, which is exactly this file. */
const PAPER_FIBER_PATH = "/images/editorial/paper-fiber.w627.webp";

let grain: THREE.Texture | null = null;
let foil: THREE.Texture | null = null;

/** The paper's grain, as a bump map. */
export function paperBumpTexture(): THREE.Texture {
  if (grain) return grain;
  grain = new THREE.TextureLoader().load(withBasePath(PAPER_FIBER_PATH));
  grain.wrapS = THREE.RepeatWrapping;
  grain.wrapT = THREE.RepeatWrapping;
  grain.repeat.set(5, 7);
  grain.colorSpace = THREE.NoColorSpace;
  grain.anisotropy = 4;
  return grain;
}

/** One authored UV mask, shared by the tilted stack and bending cover leaf. */
export function coverHologramPattern(): THREE.Texture {
  if (foil) return foil;
  foil = new THREE.TextureLoader().load(withBasePath(COVER_HOLOGRAM_PATTERN_PATH));
  foil.colorSpace = THREE.NoColorSpace;
  foil.generateMipmaps = true;
  foil.minFilter = THREE.LinearMipmapLinearFilter;
  foil.magFilter = THREE.LinearFilter;
  foil.anisotropy = 8;
  return foil;
}

/** Sends for both while the pages are still being captured. */
export function loadScenePictures() {
  paperBumpTexture();
  coverHologramPattern();
}
