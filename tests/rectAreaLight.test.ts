import { DataTexture, UniformsLib } from "three";
import { RectAreaLightTexturesLib } from "three/examples/jsm/lights/RectAreaLightTexturesLib.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LIGHT_TABLES, lightTablesReady, loadLightTables } from "@/book3d/rectAreaLight";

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
      expect(Buffer.from(dataOf(texture).buffer).equals(Buffer.from(dataOf(real[name]!).buffer))).toBe(true);
      for (const key of ["format", "type", "mapping", "wrapS", "wrapT", "magFilter", "minFilter", "anisotropy", "generateMipmaps", "flipY", "unpackAlignment", "colorSpace"] as const) {
        expect(texture[key], `${name}.${key}`).toBe(real[name]![key]);
      }
      expect([texture.image.width, texture.image.height]).toEqual([64, 64]);
    });
  });

  describe("never holds the book up", () => {
    const LIBRARY = "three/examples/jsm/lights/RectAreaLightTexturesLib.js";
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
