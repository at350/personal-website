import { DataTexture, UniformsLib } from "three";
import { RectAreaLightTexturesLib } from "three/examples/jsm/lights/RectAreaLightTexturesLib.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIGHT_TABLES, lightTablesReady, loadLightTables } from "@/book3d/rectAreaLight";
import { unpackTable } from "@/book3d/lightTables";
import { packTable } from "../scripts/light-tables-plugin.mjs";

const uniforms = UniformsLib as unknown as Record<string, DataTexture>;
const dataOf = (texture: DataTexture) =>
  (texture.image as { data: Float32Array | Uint16Array }).data;

describe("the gloss light's tables", () => {
  it("open as an identity transform that reflects nothing, then become three's own", async () => {
    /* Stand-ins: M⁻¹ = I (x = w = 1), both reflectance terms 0. */
    expect([...dataOf(uniforms.LTC_FLOAT_1!).slice(0, 8)]).toEqual([1, 0, 0, 1, 1, 0, 0, 1]);
    expect([...dataOf(uniforms.LTC_HALF_1!).slice(0, 4)]).toEqual([0x3c00, 0, 0, 0x3c00]);
    expect(dataOf(uniforms.LTC_FLOAT_2!).some(Boolean)).toBe(false);
    expect(dataOf(uniforms.LTC_HALF_2!).some(Boolean)).toBe(false);
    expect(lightTablesReady()).toBe(false);

    const before = LIGHT_TABLES.map((name) => ({ texture: uniforms[name]!, version: uniforms[name]!.version }));
    await loadLightTables();
    expect(lightTablesReady()).toBe(true);

    const real = RectAreaLightTexturesLib.init() as unknown as Record<string, DataTexture>;
    LIGHT_TABLES.forEach((name, i) => {
      const { texture, version } = before[i]!;
      /* The same object, or materials already built would keep the stand-in. */
      expect(uniforms[name]).toBe(texture);
      expect(texture.version).toBeGreaterThan(version);
      const theirs = dataOf(real[name]!);
      const ours = dataOf(texture);
      if (name.startsWith("LTC_HALF")) {
        expect(Buffer.from(ours.buffer).equals(Buffer.from(theirs.buffer))).toBe(true);
      } else {
        /* The floats are read back from the halves: a screen's smallest step is 1/255. */
        expect(ours).toHaveLength(theirs.length);
        expect(Math.max(...ours.map((value, at) => Math.abs(value - theirs[at]!)))).toBeLessThan(0.001);
      }
      for (const key of ["format", "type", "mapping", "wrapS", "wrapT", "magFilter", "minFilter", "anisotropy", "generateMipmaps", "flipY", "unpackAlignment", "colorSpace"] as const) {
        expect(texture[key], `${name}.${key}`).toBe(real[name]![key]);
      }
      expect([texture.image.width, texture.image.height]).toEqual([64, 64]);
    });
  });

  it("come back from their packing whole, whatever the numbers are", () => {
    let seed = 1;
    const noise = Uint16Array.from({ length: 64 * 64 * 4 }, () => (seed = (seed * 48271) % 2147483647) & 0xffff);
    expect(Buffer.from(unpackTable(packTable(noise)).buffer).equals(Buffer.from(noise.buffer))).toBe(true);
    expect(() => packTable(noise.subarray(4))).toThrow(/expected 16384/);
  });

  describe("never holds the book up", () => {
    const LIBRARY = "@/book3d/lightTables";
    afterEach(() => {
      vi.doUnmock(LIBRARY);
      vi.useRealTimers();
    });

    it("when the download fails", async () => {
      vi.resetModules();
      vi.doMock(LIBRARY, () => {
        throw new Error("offline");
      });
      const light = await import("@/book3d/rectAreaLight");
      await light.loadLightTables();
      expect(light.lightTablesReady()).toBe(true);
    });

    it("when it stalls: paper waits a moment, then moves without its gloss", async () => {
      vi.resetModules();
      vi.doMock(LIBRARY, () => new Promise(() => {}));
      const light = await import("@/book3d/rectAreaLight");
      vi.useFakeTimers();
      const waited = light.loadLightTables();
      await vi.advanceTimersByTimeAsync(2900);
      expect(light.lightTablesReady()).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      await waited;
      expect(light.lightTablesReady()).toBe(true);
    });
  });
});
