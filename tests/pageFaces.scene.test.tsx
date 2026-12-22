/* pageFaces.ts says which faces have to be captured before the book moves. The
   scene is what draws them, so the list is checked against the scene itself. */
import { cleanup, render } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALL_PAGE_KEYS, spreadFaces, turnFaces } from "@/book3d/pageFaces";
import { SPREADS } from "@/magazine/folio";
import { createRiffleTransition } from "@/magazine/riffle";

const asked = vi.hoisted(() => ({
  keys: new Set<string>(),
  /** The side each page's material was made with, fronts then backs. */
  sides: { front: new Set<number>(), back: new Set<number>() },
  foilsDropped: 0,
}));

vi.mock("@react-three/fiber", () => ({
  extend: () => {},
  useFrame: () => {},
  useThree: (pick?: (state: unknown) => unknown) => {
    const state = {
      camera: new THREE.PerspectiveCamera(),
      gl: {},
      size: { width: 1440, height: 900 },
      advance: () => {},
    };
    return pick ? pick(state) : state;
  },
}));
vi.mock("@/book3d/renderGate", () => ({ RenderOnChange: () => null }));
vi.mock("@/book3d/scenePictures", () => ({
  paperBumpTexture: () => new THREE.Texture(),
  coverHologramPattern: () => new THREE.Texture(),
}));
vi.mock("@/book3d/coverHologramMaterial", () => ({
  createCoverHologramMaterial: () => {
    const foil = new THREE.MeshBasicMaterial();
    foil.addEventListener("dispose", () => (asked.foilsDropped += 1));
    return foil;
  },
  updateCoverHologramMaterial: () => {},
}));
vi.mock("@/book3d/usePageMaterial", () => ({
  setPaperMaterialActivity: () => {},
  usePageMaterial: (
    key: string | null,
    mirror = false,
    _bump?: THREE.Texture,
    side: THREE.Side = THREE.FrontSide,
  ) => {
    if (key) asked.keys.add(key);
    asked.sides[mirror ? "back" : "front"].add(side);
    return new THREE.MeshBasicMaterial();
  },
}));

import { BookScene, type BookMotion } from "@/book3d/BookScene";
import { DriftBook } from "@/drift/DriftBook";

// react-dom has no <rectAreaLight>; this is the one method an effect calls on it.
Object.assign(HTMLElement.prototype, { lookAt() {} });

/** react-dom complains about the scene's elements, and jsdom has no 2D canvas. */
function standInForWebGL() {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ fillRect: () => {} }) as unknown as CanvasRenderingContext2D,
  );
}

/** Every page the scene puts on paper while this is mounted. */
function drawnBy(scene: React.ReactElement): string[] {
  asked.keys = new Set();
  standInForWebGL();
  render(scene);
  cleanup();
  return [...asked.keys].sort();
}

const motion = () =>
  ({ leaf: null, foilTilt: 0, onPose: null, onSettled: null }) as unknown as BookMotion;

const book = (
  current: number,
  sheet: number | null,
  riffle: ReturnType<typeof createRiffleTransition>,
) => (
  <BookScene
    motion={motion()}
    sheet={sheet}
    current={current}
    riffle={riffle}
    pw={594}
    ph={792}
    onRiffleComplete={() => {}}
  />
);

const spreads = SPREADS.map((_, index) => index);
const sorted = (keys: readonly string[]) => [...keys].sort();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the faces the scene draws", () => {
  it.each(spreads)("are the ones listed for spread %i, at rest and on every way out", (from) => {
    expect(drawnBy(book(from, null, null))).toEqual(sorted(spreadFaces(from)));
    for (const to of spreads) {
      if (to === from) continue;
      const riffle = createRiffleTransition(from, to);
      const sheet = riffle ? null : Math.min(from, to);
      expect(drawnBy(book(from, sheet, riffle)), `${from} to ${to}`).toEqual(
        sorted(turnFaces(from, to)),
      );
    }
  });

  it("are made as the fronts and backs they are, so their shaders are ready before a turn", () => {
    asked.sides = { front: new Set(), back: new Set() };
    drawnBy(book(3, null, null));
    expect([...asked.sides.front]).toEqual([THREE.FrontSide]);
    expect([...asked.sides.back]).toEqual([THREE.BackSide]);
  });

  it("keep the foil's shader when the cover lifts, for the leaf that takes it over", () => {
    standInForWebGL();
    const view = render(book(0, null, null));
    asked.foilsDropped = 0;
    view.rerender(book(0, 0, null));
    expect(asked.foilsDropped).toBe(0);
    view.unmount();
    expect(asked.foilsDropped).toBeGreaterThan(0);
  });

  it("are all of them once the book drifts", () => {
    const drawn = drawnBy(
      <DriftBook
        currentSpread={3}
        pointer={{ x: 0, y: 0, active: false } as never}
        pw={594}
        ph={792}
        shift={0}
        paperBump={new THREE.Texture()}
        landing={false}
      />,
    );
    expect(drawn).toEqual(sorted(ALL_PAGE_KEYS));
  });
});
