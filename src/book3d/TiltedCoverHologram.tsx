import type { BookMotion } from "./bookMotion";
import { useCoverHologramMaterial } from "./useCoverFoil";

/** Transparent at untouched rest; revealed imperatively by regular 3D tilt.
    Hidden rather than taken away when there is no cover to tilt: three.js drops
    a shader with the last material that uses it, and the leaf that carries the
    cover off would stop to compile the same one again. */
export function TiltedCoverHologram({
  motion,
  pw,
  ph,
  visible,
}: {
  motion: BookMotion;
  pw: number;
  ph: number;
  visible: boolean;
}) {
  const material = useCoverHologramMaterial(motion);
  return (
    <mesh
      position={[pw / 2, 0, 0.32]}
      material={material}
      renderOrder={3}
      visible={visible}
    >
      <planeGeometry args={[pw, ph]} />
    </mesh>
  );
}
