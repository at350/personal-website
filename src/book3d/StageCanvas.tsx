/* Everything that needs three.js, in one chunk. The stage downloads it while
   the opening pages rasterize; the mode cursors ride along, so by the time the
   book is drawn a mode switch can render its cursor in the same commit,
   online or off. */

import { useEffect, useRef, type ReactNode } from "react";
import { Canvas } from "@react-three/fiber";
import { WebGLRenderer, type WebGLRendererParameters } from "three";
import { watchContext } from "./contextWatch";
import { loadLightTables } from "./rectAreaLight";
import { loadScenePictures } from "./scenePictures";

export { BookScene } from "./BookScene";
export { lightTablesReady, loadLightTables } from "./rectAreaLight";
export { IgniteCursor } from "@/components/IgniteCursor";
export { DriftCursor } from "@/components/DriftCursor";

/** What R3F has been given for each canvas: it asks on every commit until it
    has a renderer, and two of them must not share one canvas. */
const renderers = new WeakMap<object, Promise<WebGLRenderer>>();

/** The canvas sets itself up while the pages are still being captured; the
    scene joins it with the pages already in hand, so its first frame is the
    finished book. */
export function StageCanvas({
  drawn,
  onUnavailable,
  children,
}: {
  drawn: boolean;
  /** This browser has no WebGL to draw the book with, or has lost it. */
  onUnavailable?: () => void;
  children: ReactNode;
}) {
  const rendererFor = (settings: WebGLRendererParameters & { canvas: object }) => {
    const known = renderers.get(settings.canvas);
    if (known) return known;
    const renderer = new Promise<WebGLRenderer>((resolve) => {
      try {
        resolve(new WebGLRenderer(settings));
      } catch {
        // R3F would raise this where nothing can catch it. Left waiting, it
        // does nothing until the stage is taken down.
        onUnavailable?.();
      }
    });
    renderers.set(settings.canvas, renderer);
    return renderer;
  };
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    loadScenePictures();
    void loadLightTables();
  }, []);
  useEffect(() => {
    if (!canvasRef.current || !onUnavailable) return;
    return watchContext(canvasRef.current, onUnavailable);
  }, [onUnavailable]);
  return (
    <Canvas
      ref={canvasRef}
      className={`bstage__canvas${drawn ? " bstage__canvas--drawn" : ""}`}
      shadows="percentage"
      // White paper must render as white paper: no filmic curve between the
      // texture and the screen, or the mesh reads gray next to the live page.
      flat
      gl={rendererFor}
      // By default the size it needs to start is held back 50 ms, in case the
      // page is being scrolled. This one never is.
      resize={{ debounce: 0 }}
      onCreated={({ gl }) => {
        // Reading each shader's log means waiting for each shader.
        gl.debug.checkShaderErrors = import.meta.env.DEV;
      }}
      dpr={[1, 2]}
    >
      {children}
    </Canvas>
  );
}
