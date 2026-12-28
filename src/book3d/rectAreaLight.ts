/* A rect-area light shines through two lookup tables, too heavy to hold the
   book up for even once packed (lightTables.ts). Only paper in motion shows
   the gloss light: at paperActivity 0 the page shader multiplies its every
   term by zero (paperMaterial.ts). So the book opens on stand-ins and the real
   numbers follow in a chunk of their own, written into the same textures.

   The stand-ins are the identity transform with no reflectance: the light adds
   nothing, and everything stays finite. All-zero tables would not do. They
   divide by zero, and a NaN survives being multiplied by zero. */

import {
  ClampToEdgeWrapping,
  DataTexture,
  DataUtils,
  FloatType,
  HalfFloatType,
  LinearFilter,
  NearestFilter,
  RGBAFormat,
  UVMapping,
  UniformsLib,
} from "three";

const SIZE = 64;
const HALF_FLOAT_ONE = 0x3c00;

export const LIGHT_TABLES = ["LTC_FLOAT_1", "LTC_FLOAT_2", "LTC_HALF_1", "LTC_HALF_2"] as const;
type LightTable = (typeof LIGHT_TABLES)[number];

/** Same shape and sampling as three's own (RectAreaLightTexturesLib). */
function standIn(name: LightTable): DataTexture {
  const half = name.startsWith("LTC_HALF");
  const texels = SIZE * SIZE * 4;
  const data = half ? new Uint16Array(texels) : new Float32Array(texels);
  if (name.endsWith("_1")) {
    const one = half ? HALF_FLOAT_ONE : 1;
    for (let i = 0; i < texels; i += 4) data[i] = data[i + 3] = one;
  }
  const texture = new DataTexture(
    data,
    SIZE,
    SIZE,
    RGBAFormat,
    half ? HalfFloatType : FloatType,
    UVMapping,
    ClampToEdgeWrapping,
    ClampToEdgeWrapping,
    LinearFilter,
    NearestFilter,
    1,
  );
  texture.needsUpdate = true;
  return texture;
}

const uniforms = UniformsLib as unknown as Record<LightTable, DataTexture>;
for (const name of LIGHT_TABLES) uniforms[name] ??= standIn(name);

let ready = false;
let arriving: Promise<void> | null = null;
/** How long moving paper waits for its gloss before it goes without. */
const PATIENCE = 3000;

/** Whether paper can move: under the real light, or without waiting for it. */
export const lightTablesReady = () => ready;

/** Fetches the real tables once. The textures keep their identity: three reads
    them into a material when it is built, so new objects would go unnoticed.
    A slow or failed download resolves too: the gloss stays off until the
    tables are here, and the book works. */
export function loadLightTables(): Promise<void> {
  arriving ??= Promise.race([
    import("./lightTables")
      .then(install)
      .catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, PATIENCE)),
  ]).then(() => {
    ready = true;
  });
  return arriving;
}

/** The float tables get the same numbers as the half ones. That is within a
    thousandth of three's own, a quarter of the smallest step a screen shows. */
function install({ lightTables }: typeof import("./lightTables")): void {
  const [first, second] = lightTables();
  for (const name of LIGHT_TABLES) {
    const halves = (name.endsWith("_1") ? first : second)!;
    const { data } = uniforms[name].image as { data: Float32Array | Uint16Array };
    if (data instanceof Uint16Array) data.set(halves);
    else halves.forEach((half, i) => (data[i] = DataUtils.fromHalfFloat(half)));
    uniforms[name].needsUpdate = true;
  }
}
