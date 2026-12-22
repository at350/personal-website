import { afterEach, describe, expect, it, vi } from "vitest";
import { canvasLooksBlank } from "@/book3d/pageTextures";

/* jsdom has no canvas, so this one keeps grey pixels: enough to lay one canvas
   over another, darkest value first, and read the result. */

const WHITE = 255;
const pixels = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>();
/** Every read, as [width, height]. */
const reads: [number, number][] = [];

function contextOf(canvas: HTMLCanvasElement) {
  const own = () => {
    const known = pixels.get(canvas);
    if (known) return known;
    const fresh = new Uint8ClampedArray(canvas.width * canvas.height);
    pixels.set(canvas, fresh);
    return fresh;
  };
  return {
    fillStyle: "",
    globalCompositeOperation: "source-over",
    fillRect() {
      expect(this.fillStyle).toBe("#ffffff");
      own().fill(WHITE);
    },
    drawImage(source: HTMLCanvasElement, left: number, top: number) {
      expect(this.globalCompositeOperation).toBe("darken");
      const from = pixels.get(source)!;
      const to = own();
      // jsdom works a canvas's size out on every read, too slow to ask per pixel.
      const { width, height } = canvas;
      const { width: sourceWidth, height: sourceHeight } = source;
      for (let y = 0; y < height; y += 1) {
        const sy = y - top;
        if (sy < 0 || sy >= sourceHeight) continue;
        for (let x = 0; x < width; x += 1) {
          const sx = x - left;
          if (sx < 0 || sx >= sourceWidth) continue;
          const at = y * width + x;
          to[at] = Math.min(to[at]!, from[sy * sourceWidth + sx]!);
        }
      }
    },
    getImageData(_x: number, _y: number, width: number, height: number) {
      reads.push([width, height]);
      const grey = own();
      const data = new Uint8ClampedArray(width * height * 4);
      grey.forEach((value, at) => data.set([value, value, value, 255], at * 4));
      return { data };
    },
  };
}

function page(width: number, height: number, ink?: { x: number; y: number; grey?: number }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const grey = new Uint8ClampedArray(width * height).fill(WHITE);
  if (ink) grey[ink.y * width + ink.x] = ink.grey ?? 14;
  pixels.set(canvas, grey);
  return canvas;
}

function standIn(context: (canvas: HTMLCanvasElement) => unknown = contextOf) {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return context(this) as never;
  });
}

afterEach(() => {
  reads.length = 0;
  vi.restoreAllMocks();
});

describe("telling a blank page from a printed one", () => {
  // The size a page really has, and one that fits inside a single tile.
  it.each([
    [672, 896],
    [90, 60],
  ])("finds a single pixel of ink anywhere on a %d by %d page", (width, height) => {
    standIn();
    expect(canvasLooksBlank(page(width, height))).toBe(true);
    for (const [x, y] of [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
      [Math.floor(width / 2), Math.floor(height / 3)],
      [Math.floor(width / 5) + 1, Math.floor(height / 7) + 1],
    ] as const) {
      expect(canvasLooksBlank(page(width, height, { x, y })), `${x}, ${y}`).toBe(false);
    }
  });

  it("takes paper a shade off white for paper", () => {
    standIn();
    expect(canvasLooksBlank(page(200, 200, { x: 40, y: 40, grey: 251 }))).toBe(true);
    expect(canvasLooksBlank(page(200, 200, { x: 40, y: 40, grey: 240 }))).toBe(false);
  });

  it("reads back a small tile, never the page itself", () => {
    standIn();
    canvasLooksBlank(page(672, 896));
    expect(reads).toHaveLength(1);
    expect(reads[0]![0] * reads[0]![1]).toBeLessThan((672 * 896) / 30);
  });

  it("calls a page with no size blank, and one it may not read printed", () => {
    standIn();
    const nothing = document.createElement("canvas");
    nothing.width = 0;
    expect(canvasLooksBlank(nothing)).toBe(true);

    vi.restoreAllMocks();
    standIn((canvas) => ({
      ...contextOf(canvas),
      getImageData() {
        throw new DOMException("tainted", "SecurityError");
      },
    }));
    expect(canvasLooksBlank(page(200, 200))).toBe(false);

    vi.restoreAllMocks();
    standIn(() => null);
    expect(canvasLooksBlank(page(200, 200))).toBe(false);
  });
});
