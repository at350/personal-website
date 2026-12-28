/* The two materials of a burning sheet: what the reader sees of it, and what its
   shadow is cast from. */
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { charBurnPaper, curlBurnPaper, cutBurnShadow } from "./burnPaperShader";
import { FIELD_H, FIELD_W } from "./burnSimulation";

/**
 * Shadow-pass material that knows about the burn cut. The reading book's
 * leaves cast the soft desk shadow; without an equivalent caster the shadow
 * vanished the instant Ignite mounted. A plain depth material would bring it
 * back as an eternal full rectangle, so this one discards consumed fragments
 * — the shadow erodes together with the paper. The soft 4px-radius shadow
 * cannot resolve the ragged procedural threshold, so a constant cut suffices.
 */
export function useBurnDepthMaterial(
  burnMap: THREE.DataTexture,
  side: "left" | "right",
  layer: number,
  maxLayers: number,
) {
  const material = useMemo(() => {
    const depth = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
    });
    depth.defines = { USE_UV: "" };
    depth.customProgramCacheKey = () => "ignite-burn-depth-v1";
    depth.onBeforeCompile = (shader) => {
      shader.uniforms.igniteMap = { value: burnMap };
      shader.uniforms.igniteLayer = { value: layer };
      shader.uniforms.igniteMaxLayers = { value: maxLayers };
      shader.uniforms.igniteUvOffset = { value: side === "left" ? 0 : 0.5 };
      shader.fragmentShader = cutBurnShadow(shader.fragmentShader);
    };
    return depth;
  }, [burnMap, layer, maxLayers, side]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
}

export function useBurnPageMaterial(
  source: THREE.Texture | null,
  burnMap: THREE.DataTexture,
  side: "left" | "right",
  layer: number,
  maxLayers: number,
  pw: number,
  ph: number,
) {
  const shaderRef = useRef<{
    uniforms: { igniteTime?: { value: number } };
  } | null>(null);
  const material = useMemo(() => {
    const next = new THREE.MeshStandardMaterial({
      map: source,
      color: 0xffffff,
      side: THREE.DoubleSide,
      // The reading book runs the same captured pages through the default
      // tone-mapping pipeline; matching it keeps the flatten transition
      // seamless instead of shifting the paper's white point.
      toneMapped: true,
      roughness: 0.92,
      metalness: 0,
      flatShading: false,
      alphaTest: 0.015,
      alphaToCoverage: true,
    });
    next.customProgramCacheKey = () => "ignite-progressive-paper-v8";
    next.onBeforeCompile = (shader) => {
      shader.uniforms.igniteMap = { value: burnMap };
      shader.uniforms.igniteLayer = { value: layer };
      shader.uniforms.igniteMaxLayers = { value: maxLayers };
      shader.uniforms.igniteTime = { value: 0 };
      shader.uniforms.igniteUvOffset = { value: side === "left" ? 0 : 0.5 };
      shader.uniforms.igniteMapSize = {
        value: new THREE.Vector2(FIELD_W, FIELD_H),
      };
      shader.uniforms.ignitePageSize = { value: new THREE.Vector2(pw, ph) };
      shader.vertexShader = curlBurnPaper(shader.vertexShader);
      shader.fragmentShader = charBurnPaper(shader.fragmentShader);
      shaderRef.current = shader;
    };
    return next;
  }, [burnMap, layer, maxLayers, ph, pw, side, source]);

  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ clock }) => {
    const shader = shaderRef.current;
    if (shader?.uniforms.igniteTime) {
      shader.uniforms.igniteTime.value = clock.elapsedTime;
    }
  });
  return material;
}
