/* Mounts the real scene with the real R3F reconciler and only the elements
   src/book3d/threeCatalogue.ts registers: <Canvas>, the one place R3F registers
   all of three.js, is not used. An element the catalogue lacks throws here. */
import { act, type ComponentProps } from "react";
import { createRoot, type ReconcilerRoot } from "@react-three/fiber";
import type { Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookScene, type BookMotion } from "@/book3d/BookScene";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MISSING = /not part of the THREE namespace/;

const motion = (over: Partial<BookMotion> = {}): BookMotion => ({
  leaf: null,
  current: 2,
  progress: 0,
  velocity: 0,
  target: null,
  dragTarget: 0,
  dragging: false,
  grabY: 0,
  grabOffsetY: 0,
  turnDirection: 1,
  released: false,
  releasedDrag: false,
  sheetEnergy: 0,
  settleHold: 0,
  swapReady: false,
  shift: 0,
  turnShift: 0,
  coverVertices: null,
  pointerX: 0,
  pointerY: 0,
  pointerActive: false,
  foilPointerX: 0,
  foilPointerY: 0,
  turnPointerX: 0,
  turnPointerY: 0,
  turnPointerActive: false,
  foilTilt: 0,
  poseTarget: 0,
  pose: 0,
  turnPose: 0,
  handoff: 0,
  onPose: null,
  onSettled: null,
  riffleProgress: 0,
  hurried: false,
  frontTurn: null,
  backTurn: null,
  ...over,
});
const lifted = { progress: 0.4, target: 1 };
const pointer = { u: 0.5, v: 0.5, x: 0, y: 0, inside: true, pressed: true, pointerType: "mouse" };
const base = {
  sheet: null,
  current: 2,
  riffle: null,
  pw: 640,
  ph: 853,
  onRiffleComplete: () => {},
  motion: motion(),
};

/** As much of a renderer as the scene touches before anything is drawn. */
const renderer = () => ({
  render: vi.fn(),
  compile: () => {},
  setPixelRatio: () => {},
  getPixelRatio: () => 1,
  setSize: () => {},
  toneMapping: 0,
  toneMappingExposure: 1,
  outputColorSpace: "srgb",
  getClearAlpha: () => 1,
  getClearColor: (color: unknown) => color,
  shadowMap: {},
  clippingPlanes: [],
  capabilities: {},
  info: { render: {} },
  domElement: document.createElement("canvas"),
});
/** A 2d context that takes everything and draws nothing. */
const context = new Proxy(
  {},
  {
    get: (_, key) =>
      key === "canvas" ? null : () => ({ data: new Uint8ClampedArray(4) }),
    set: () => true,
  },
);

let root: ReconcilerRoot<HTMLCanvasElement>;
let gl: ReturnType<typeof renderer>;
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("reportError", (error: unknown) => {
    throw error;
  });
  gl = renderer();
  root = createRoot(document.createElement("canvas"));
  await root.configure({
    frameloop: "never",
    size: { width: 1440, height: 900, top: 0, left: 0 },
    gl: gl as never,
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const typesIn = (scene: Scene) => {
  const types = new Set<string>();
  scene.traverse((object) => types.add(object.type));
  return [...types];
};

describe("the scene, drawn from the catalogue alone", { timeout: 30_000 }, () => {
  it.each([
    ["at rest", {}],
    ["with a leaf in the air", { sheet: 2, motion: motion({ leaf: 2, ...lifted }) }],
    [
      "on the cover, where the foil shows",
      { sheet: 0, current: 0, motion: motion({ current: 0, leaf: 0, ...lifted }) },
    ],
    ["riffling", { riffle: { from: 2, to: 7, direction: 1, visibleSheets: [2, 3, 4, 5, 6] } }],
    ["burning", { ignite: { active: true, revision: 1, pointer, reducedMotion: false } }],
    ["drifting", { drift: { active: true, revision: 1, pointer, shift: 0, landing: false } }],
  ])("mounts and steps %s", async (_name, over) => {
    const props = { ...base, ...over } as unknown as ComponentProps<typeof BookScene>;
    let store: ReturnType<typeof root.render> | undefined;
    await act(async () => {
      store = root.render(<BookScene {...props} />);
      await Promise.resolve();
    });
    await act(async () => {
      for (let frame = 1; frame <= 30; frame += 1) store!.getState().advance(frame / 60);
    });
    const scene = store!.getState().scene as Scene;
    expect(scene.children.length).toBeGreaterThan(3);
    expect(typesIn(scene)).toEqual(
      expect.arrayContaining(["DirectionalLight", "Group", "Mesh"]),
    );
    expect(errors.mock.calls.filter(([message]: unknown[]) => MISSING.test(String(message)))).toEqual([]);
  });

  it.each([
    ["with motion", false],
    ["with less motion", true],
  ])("draws Ignite only while something burns, %s", async (_name, reducedMotion) => {
    const hand = { ...pointer, inside: false, pressed: false };
    const onComplete = vi.fn();
    const ignite = { active: true, revision: 1, pointer: hand, reducedMotion, onComplete };
    // Lying flat already, as the book does before Ignite begins.
    const flat = motion({ pose: 1, poseTarget: 1 });
    const props = { ...base, motion: flat, ignite } as unknown as ComponentProps<typeof BookScene>;
    let store: ReturnType<typeof root.render> | undefined;
    await act(async () => {
      store = root.render(<BookScene {...props} />);
      await Promise.resolve();
    });
    let now = 0;
    /** How many of the next `count` frames were drawn. */
    const drawn = (count: number, step = 1 / 60) => {
      gl.render.mockClear();
      for (let i = 0; i < count; i += 1) store!.getState().advance((now += step));
      return gl.render.mock.calls.length;
    };
    drawn(10);
    expect(drawn(30)).toBe(0);

    Object.assign(hand, { inside: true, pressed: true });
    expect(drawn(30)).toBe(30);

    // The hand sweeps the paper until all of it is gone.
    for (let i = 0; i < 4000 && onComplete.mock.calls.length === 0; i += 1) {
      Object.assign(hand, { u: ((i * 37) % 100) / 100, v: ((i * 61) % 100) / 100 });
      drawn(1, 0.12);
    }
    expect(onComplete).toHaveBeenCalledOnce();
    hand.inside = false;

    // Its smoke goes on for a while.
    expect(drawn(60)).toBe(60);
    drawn(100, 0.1);
    expect(drawn(30)).toBe(0);
  });

  it("would notice a missing element", async () => {
    // Fiber 9.8 throws out of act() itself, where 9.7 rejected its promise.
    await expect(async () => {
      await act(async () => {
        root.render(<torusKnotGeometry />);
        await Promise.resolve();
      });
    }).rejects.toThrow(MISSING);
  });
});
