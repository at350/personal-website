/* The cover's foil as a material, for whichever sheet of paper carries it. */

import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { isMovingCoverSheet } from "@/magazine/coverHologram";
import type { BookMotion } from "./bookMotion";
import {
  createCoverHologramMaterial,
  updateCoverHologramMaterial,
} from "./coverHologramMaterial";
import { coverHologramPattern } from "./scenePictures";

/** The cover's foil, lit by the live pointer. */
export function useCoverHologramMaterial(motion: BookMotion) {
  const material = useStillCoverHologramMaterial();
  useFrame(() => {
    updateCoverHologramMaterial(material, {
      pointerX: motion.foilPointerX,
      pointerY: motion.foilPointerY,
      progress: isMovingCoverSheet(motion.leaf) ? motion.progress : 0,
      tilt: motion.foilTilt,
    });
  });
  return material;
}

/** The same foil for a leaf that lights it from its own clock. */
export function useStillCoverHologramMaterial() {
  const material = useMemo(
    () => createCoverHologramMaterial(coverHologramPattern()),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  return material;
}
