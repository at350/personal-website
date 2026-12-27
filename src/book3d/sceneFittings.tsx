/* What stands around the book: the camera, the soft light over the page, and
   the clock for a window nobody is looking at. */

import { useEffect, useLayoutEffect, useRef } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";

const CAM_FOV = 22;

export function GlossLight({ pw, ph }: { pw: number; ph: number }) {
  const light = useRef<THREE.RectAreaLight>(null);
  useEffect(() => {
    light.current?.lookAt(0, 0, 0);
  }, [ph, pw]);
  return (
    <rectAreaLight
      ref={light}
      color={0xffffff}
      intensity={4.2}
      width={pw * 0.9}
      height={ph * 0.55}
      position={[pw * 0.72, ph * 0.42, ph * 0.9]}
    />
  );
}

/* Hidden documents get no rAF: browsers pause the loop in background tabs
   (and headless panes). Step the world manually so physics still settle and
   the canvas always has a current frame. */
export function HiddenTicker() {
  const advance = useThree((s) => s.advance);
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.hidden) advance(performance.now() / 1000);
    }, 66);
    return () => window.clearInterval(id);
  }, [advance]);
  return null;
}

export function Rig({ ph }: { ph: number }) {
  const { camera, size } = useThree();
  // A layout effect, so the first frame already has it.
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = CAM_FOV;
    const d = size.height / 2 / Math.tan(THREE.MathUtils.degToRad(CAM_FOV / 2));
    cam.position.set(0, 0, d);
    cam.near = d * 0.2;
    cam.far = d * 2.2;
    cam.updateProjectionMatrix();
  }, [camera, size, ph]);
  return null;
}
