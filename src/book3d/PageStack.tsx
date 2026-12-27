/* The pages lying on one side of the spine: a block of paper as thick as the
   leaves in it, with the open page on top. */

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { setPaperMaterialActivity, usePageMaterial } from "./usePageMaterial";

export const LEAF_THICKNESS = 2.3;

function edgeTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 8;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 8, 128);
  ctx.fillStyle = "#e9e8e4";
  for (let y = 1; y < 128; y += 3) ctx.fillRect(0, y, 8, 1);
  const t = new THREE.CanvasTexture(c);
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.y = 10;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function PageStack({
  side,
  count,
  topKey,
  pw,
  ph,
  paperBump,
}: {
  side: "left" | "right";
  count: number;
  topKey: string | null;
  pw: number;
  ph: number;
  paperBump: THREE.Texture;
}) {
  const mesh = useRef<THREE.Mesh>(null);
  const rim = useRef<THREE.LineSegments>(null);
  const topMat = usePageMaterial(topKey, false, paperBump);
  const edges = useMemo(edgeTexture, []);
  const materials = useMemo(() => {
    const paper = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const edge = new THREE.MeshBasicMaterial({ map: edges, toneMapped: false });
    // box faces: +x, -x, +y, -y, +z (camera), -z
    return [edge, edge, edge, edge, topMat, paper];
  }, [edges, topMat]);
  const geo = useMemo(() => new THREE.BoxGeometry(pw, ph, 1), [pw, ph]);
  const rimGeo = useMemo(() => new THREE.EdgesGeometry(geo, 24), [geo]);

  const shownCount = useRef(0);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 1 / 30);
    const m = mesh.current;
    if (!m) return;
    const thickness = Math.max(count * LEAF_THICKNESS, 0.001);
    const targetScale = thickness;
    if (shownCount.current === 0 && count > 0) {
      // A boundary flip reveals a stack that was hidden at near-zero
      // thickness. Landing on that degenerate box while it grows is the gray
      // flash on the freshly revealed page — the page must arrive at full
      // thickness, already in its resting state. The damp below remains for
      // thickness changes while the stack is on screen.
      m.scale.z = targetScale;
    } else {
      m.scale.z = THREE.MathUtils.damp(m.scale.z, targetScale, 12, dt);
    }
    shownCount.current = count;
    m.position.z = -m.scale.z / 2;
    m.position.x = side === "left" ? -pw / 2 : pw / 2;
    // The moving-paper accent must never leak onto a resting stack: whatever
    // this material's shared program rendered last frame, a stack face is
    // canonical pixels, always.
    setPaperMaterialActivity(topMat, 0);
    const outline = rim.current;
    if (outline) {
      outline.position.copy(m.position);
      outline.scale.copy(m.scale);
    }
  });

  return (
    <>
      {/* Visibility belongs to the React commit that changes the stack count.
          Waiting for useFrame leaves one paint where a settled boundary leaf
          is gone but its newly exposed stack is still hidden. */}
      <mesh
        ref={mesh}
        visible={count > 0}
        castShadow
        geometry={geo}
        material={materials}
      />
      <lineSegments
        ref={rim}
        visible={count > 0}
        geometry={rimGeo}
        renderOrder={3}
      >
        <lineBasicMaterial
          color="#d2d1cc"
          transparent
          opacity={0.62}
          depthWrite={false}
          toneMapped={false}
        />
      </lineSegments>
    </>
  );
}
