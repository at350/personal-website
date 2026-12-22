/* Every three.js element the book writes as JSX. R3F would otherwise register
   the whole namespace, which keeps all of three.js in the bundle (see
   scripts/r3f-catalogue-plugin.mjs). tests/threeCatalogue.test.ts reads the
   scene's JSX and fails when an element is missing here. */

import { extend } from "@react-three/fiber";
import {
  AmbientLight,
  DirectionalLight,
  Group,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Mesh,
  PlaneGeometry,
  RectAreaLight,
  ShadowMaterial,
} from "three";

export const THREE_CATALOGUE = {
  AmbientLight,
  DirectionalLight,
  Group,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Mesh,
  PlaneGeometry,
  RectAreaLight,
  ShadowMaterial,
};

extend(THREE_CATALOGUE);
