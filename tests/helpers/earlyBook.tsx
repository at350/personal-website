/* A book to handle in tests: the real stage and the real texture store.

   Only three things are stand-ins: the scene (it plays flights and poses frame
   by frame, and reports every face it would have drawn without a texture), the
   rasterizer (each capture takes a while, and may fail or hang), and the
   library wall's clock. Nothing here names the store's new functions, so the
   same journeys can be run over any implementation of the early gate. */
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import {
  StrictMode,
  useCallback,
  useEffect,
  useState,
  type ComponentType,
} from "react";
import { afterEach, beforeEach, vi } from "vitest";
import { FACES } from "@/magazine/folio";

/** What a page said when it was rasterized. */
export interface Shot {
  key: string;
  wall: number;
  filter: string | undefined;
  note: string | undefined;
  connected: boolean;
}

interface SceneProps {
  motion: {
    pose: number;
    poseTarget: number;
    leaf: number | null;
    target: number | null;
    progress: number;
    dragging: boolean;
    handoff: number;
    onSettled: (() => void) | null;
    onPose: ((pose: number, handoff: number) => void) | null;
  };
  sheet: number | null;
  current: number;
  riffle: null | { from: number; to: number; visibleSheets: readonly number[] };
  onRiffleComplete: () => void;
  onFirstDraw?: () => void;
  ignite?: { active: boolean };
  drift?: { active: boolean; landing: boolean; onLanded: () => void };
}

interface Modules {
  media: typeof import("@/components/MediaWall");
  notes: typeof import("@/magazine/persistent-interactions");
  drift: typeof import("@/components/mosaicDrift");
}

const world = vi.hoisted(() => ({
  props: null as unknown,
  modules: null as unknown,
  clocks: new Map<unknown, { currentTime: number; playing: boolean }>(),
  draw: null as unknown as (
    node: HTMLElement,
    options: { pixelRatio: number },
  ) => Promise<HTMLCanvasElement>,
}));

vi.mock("@react-three/fiber", () => ({
  Canvas: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="canvas">{children}</div>
  ),
}));
vi.mock("@/book3d/BookScene", () => ({
  BookScene: (props: SceneProps) => {
    useEffect(() => {
      world.props = props;
    });
    useEffect(() => {
      return () => {
        world.props = null;
      };
    }, []);
    return null;
  },
}));
vi.mock("html-to-image", () => ({
  toCanvas: (node: HTMLElement, options: { pixelRatio: number }) =>
    world.draw(node, options),
}));
vi.mock("@/book3d/faceRaster", async (original) => ({
  ...(await original<object>()),
  rasterizeFace: (node: HTMLElement, options: { pixelRatio: number }) =>
    world.draw(node, options),
}));
/* Pages small enough to run hundreds of times, but with the three things that
   change on real ones: the library's filter and its drifting wall, and the
   notes on two spreads. Everything they say is in their DOM, so a capture
   holds whatever the farm's copy said when it was taken. The wall runs on the
   real mosaicDrift.ts; only the browser's Animation is a stand-in. */
vi.mock("@/magazine/issue-map", async () => {
  const { useLayoutEffect, useRef } = await import("react");
  // A mock's factory runs once, but every journey starts from fresh modules:
  // the pages must talk to the ones the book under test is using.
  const live = () => world.modules as Modules;

  function Track({ name }: { name: string }) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
      const track = ref.current!;
      const farm = track.closest("[data-capture-key]") !== null;
      const clock = {
        currentTime: 0,
        playing: true,
        play() {
          this.playing = true;
        },
        pause() {
          this.playing = false;
        },
        effect: { getComputedTiming: () => ({ duration: WALL_LOOP }) },
      };
      if (!farm) world.clocks.set(track, clock);
      Object.assign(track, { getAnimations: () => (farm ? [] : [clock]) });
      // jsdom's CSS parser may not keep a calc() of percentages.
      if (farm) {
        Object.defineProperty(track, "style", {
          configurable: true,
          value: { transform: "" },
        });
      }
      const leave = live().drift.registerMosaicTrack(track, name, false, farm);
      return () => {
        leave();
        world.clocks.delete(track);
      };
    }, [name]);
    return <div ref={ref} data-wall="" />;
  }
  function Library({ face }: { face: string }) {
    const filter = live().media.useLibraryFilter();
    const name = `${filter}:${face}:0`;
    return (
      <div data-filter={filter}>
        <Track key={name} name={name} />
      </div>
    );
  }
  const Noted = ({ spread }: { spread: "features" | "resume" }) => (
    <p data-note={live().notes.usePersistentInteraction(spread).openKey ?? "none"}>
      page
    </p>
  );
  return {
    ISSUE: Array.from({ length: 11 }, (_, index) => ({
      Component:
        index === 7
          ? Library
          : index === 4
            ? () => <Noted spread="features" />
            : index === 6
              ? () => <Noted spread="resume" />
              : () => <p>page</p>,
      settlesAfterMount: index === 7,
    })),
  };
});

/** One loop of the wall, in ms. */
const WALL_LOOP = 26_000;

/* The scene and the fallback rasterizer may come in chunks of their own. A
   download takes real time, which the fake clock would run past, so both are
   fetched before the book opens. */
const lateChunks = import.meta.glob([
  "@/book3d/StageCanvas.tsx",
  "@/book3d/htmlToImageRaster.ts",
]);
/** Where a column stands, 0 to 1: a live one by its clock, the farm's by its
    fixed offset. */
function wallPhase(page: Element): number {
  const track = page.querySelector<HTMLElement>("[data-wall]");
  if (!track) return 0;
  const clock = world.clocks.get(track);
  if (clock) return (clock.currentTime % WALL_LOOP) / WALL_LOOP;
  const offset = /\* ([\d.e-]+)\)\)$/.exec(track.style.transform);
  return offset ? Number(offset[1]) : 0;
}

export const KEYS = new Set(FACES.map((face) => `${face.spread}:${face.side}`));
export const LIBRARY = 7;
export const NOTES: Record<number, "features" | "resume"> = { 4: "features", 6: "resume" };

/** What the scene draws. Checked against BookScene, IgniteBook and DriftBook
    themselves in the face-set test. */
export function drawnFaces(props: SceneProps): string[] {
  const rest = (spread: number) => [`${spread}:verso`, `${spread}:recto`];
  const keys: string[] = [];
  if (props.ignite?.active) {
    for (let s = 1; s <= props.current; s += 1) keys.push(`${s}:verso`);
    for (let s = props.current; s <= 9; s += 1) keys.push(`${s}:recto`);
  } else if (props.drift?.active) {
    keys.push(...KEYS);
  } else if (props.riffle) {
    keys.push(...rest(props.riffle.from), ...rest(props.riffle.to));
    for (const sheet of props.riffle.visibleSheets) {
      keys.push(`${sheet}:recto`, `${sheet + 1}:verso`);
    }
  } else if (props.sheet !== null) {
    keys.push(...rest(props.sheet), ...rest(props.sheet + 1));
  } else {
    keys.push(...rest(props.current));
  }
  return [...new Set(keys)].filter((key) => KEYS.has(key));
}

/** Mulberry32: a journey is its seed. */
export function dice(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Host {
  setTarget: (spread: number) => void;
  setMode: (mode: string) => void;
  setPresent: (present: boolean) => void;
}

let hidden = false;
let parkedFrames: FrameRequestCallback[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  hidden = false;
  parkedFrames = [];
  world.props = null;
  world.clocks.clear();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    if (hidden) parkedFrames.push(callback);
    else setTimeout(() => (hidden ? parkedFrames.push(callback) : callback(0)), 16);
    return 0;
  });
  vi.stubGlobal(
    "matchMedia",
    vi.fn((media: string) => ({
      matches: false,
      media,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
  Object.defineProperty(globalThis, "CSS", {
    configurable: true,
    value: { escape: (value: string) => value },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ fillRect: () => {} }) as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  window.innerWidth = 1440;
  window.innerHeight = 900;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "hidden");
});

/** A canvas that remembers what it is a picture of. */
export function print(shot: Shot): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 4;
  return Object.assign(canvas, { shot });
}

interface Options {
  opening: number;
  strict?: boolean;
  /** Mode the visitor chose while the loader was still up. */
  mode?: string;
  /** Takes over a capture; null leaves it to the usual latency. */
  script?: (key: string, shot: Shot) => Promise<HTMLCanvasElement> | null;
  /** Chance that a capture throws, and that it never answers. */
  fail?: number;
  hang?: number;
  random?: () => number;
  latency?: () => number;
}

export async function openBook({
  opening,
  strict = false,
  mode: openingMode = "read",
  script,
  fail = 0,
  hang = 0,
  random = () => 0.5,
  latency = () => 1 + Math.floor(random() * 12),
}: Options) {
  world.modules = {
    media: await import("@/components/MediaWall"),
    notes: await import("@/magazine/persistent-interactions"),
    drift: await import("@/components/mosaicDrift"),
  } satisfies Modules;
  const { BookStage } = (await import("@/book3d/BookStage")) as unknown as {
    BookStage: ComponentType<Record<string, unknown>>;
  };
  const store = (await import("@/book3d/pageTextures")) as unknown as {
    getPageCanvas?: (key: string) => HTMLCanvasElement | null;
    getPageTexture?: (key: string) => { image: unknown } | null;
  };
  for (const load of Object.values(lateChunks)) {
    const chunk = (await load()) as { loadLightTables?: () => Promise<unknown> };
    await chunk.loadLightTables?.();
  }
  /** What was rasterized for this face, if anything has been. */
  const pictureOf = (key: string) =>
    (store.getPageCanvas
      ? store.getPageCanvas(key)
      : (store.getPageTexture!(key)?.image ?? null)) as { shot?: Shot } | null;
  const wallModule = await import("@/components/MediaWall");
  const notes = await import("@/magazine/persistent-interactions");
  let filterNow: string = "all";
  const media = {
    readFilterForTest: () => filterNow,
    setLibraryFilter: (next: string) => {
      filterNow = next;
      wallModule.setLibraryFilter(next as Parameters<typeof wallModule.setLibraryFilter>[0]);
    },
  };

  const problems: string[] = [];
  const journal: string[] = [];
  const captures: {
    key: string;
    /** Paper in the air, or a mode running, when the raster began. */
    moving: boolean;
    /** The book still tilting or flattening. */
    posing: boolean;
    ratio: number;
    frame: number;
  }[] = [];
  const settled: number[] = [];
  const chance = { fail, hang };
  let frames = 0;
  let flight = 0;
  let flying: unknown = null;
  const announced = new WeakSet<object>();
  const report = (text: string) => {
    if (problems.length < 6 && !problems.includes(text)) problems.push(text);
  };
  const scene = () => world.props as SceneProps | null;
  const moving = () => {
    const props = scene();
    return Boolean(
      props &&
        (props.sheet !== null ||
          props.riffle ||
          props.motion.dragging ||
          props.ignite?.active ||
          props.drift?.active),
    );
  };

  world.draw = (node, options) => {
    const key = node.dataset.captureKey!;
    const shot: Shot = {
      key,
      wall: wallPhase(node),
      filter: node.querySelector<HTMLElement>("[data-filter]")?.dataset.filter,
      note: node.querySelector<HTMLElement>("[data-note]")?.dataset.note,
      connected: node.isConnected,
    };
    const motion = scene()?.motion;
    captures.push({
      key,
      moving: moving(),
      posing: motion !== undefined && Math.abs(motion.pose - motion.poseTarget) > 1e-3,
      ratio: options.pixelRatio,
      frame: frames,
    });
    const scripted = script?.(key, shot);
    if (scripted) return scripted;
    return new Promise((resolve, reject) => {
      const roll = random();
      if (roll < chance.hang) return;
      setTimeout(() => {
        if (roll < chance.hang + chance.fail) {
          reject(new Error("raster"));
          return;
        }
        resolve(print(shot));
      }, latency() * 16);
    });
  };
  let host!: Host;
  function Shell() {
    const [target, setTarget] = useState(opening);
    const [mode, setMode] = useState(openingMode);
    const [present, setPresent] = useState(true);
    useEffect(() => {
      host = { setTarget, setMode, setPresent };
    }, []);
    // App.tsx: a settled spread is mirrored into the URL.
    const onSettled = useCallback(
      (index: number) => {
        settled.push(index);
        if (index !== target) setTarget(index);
      },
      [target],
    );
    return present ? (
      <BookStage
        targetSpread={target}
        onSpreadSettled={onSettled}
        experienceMode={mode}
        onExperienceModeChange={setMode}
      />
    ) : null;
  }
  const view = render(
    strict ? (
      <StrictMode>
        <Shell />
      </StrictMode>
    ) : (
      <Shell />
    ),
  );

  /** One animation frame of the scene, and what it would have shown. */
  const frame = () => {
    frames += 1;
    world.clocks.forEach((clock) => {
      if (clock.playing) clock.currentTime += 16;
    });
    const props = scene();
    if (!props) return;
    const { motion } = props;
    if (props.onFirstDraw && !announced.has(motion)) {
      announced.add(motion);
      props.onFirstDraw();
    }
    motion.pose += (motion.poseTarget - motion.pose) * 0.4;
    if (Math.abs(motion.poseTarget - motion.pose) < 1e-3) motion.pose = motion.poseTarget;

    const paper = props.riffle ?? props.sheet;
    if (paper !== flying) {
      flying = paper;
      flight = 0;
    }
    flight += 1;
    if (props.riffle && flight > 14) props.onRiffleComplete();
    else if (
      props.sheet !== null &&
      !motion.dragging &&
      motion.target !== null &&
      flight > 10
    ) {
      const done = motion.onSettled;
      motion.onSettled = null;
      motion.target = null;
      flight = 0;
      done?.();
    }
    if (props.drift?.landing) {
      flight += 1;
      if (flight > 14) props.drift.onLanded();
    }

    const turning = props.sheet !== null || props.riffle !== null || motion.dragging;
    motion.handoff = turning ? 0 : motion.pose;
    motion.onPose?.(motion.pose, motion.handoff);

    const overlay = view.container.querySelector<HTMLElement>(".bstage__spread");
    const canvasShows = Number(overlay?.style.opacity ?? 0) < 0.98;
    const where = props.ignite?.active
      ? "Ignite"
      : props.drift?.active
        ? "Drift"
        : props.riffle
          ? `riffle ${props.riffle.from}->${props.riffle.to}`
          : props.sheet !== null
            ? `sheet ${props.sheet}`
            : `rest ${props.current}`;
    for (const key of drawnFaces(props)) {
      const picture = pictureOf(key);
      if (!picture) {
        report(`frame ${frames}: ${where} draws ${key} with no texture`);
        continue;
      }
      const { shot } = picture;
      if (!shot) continue; // last-resort paper
      if (!shot.connected) report(`${where} draws ${key} rasterized off the page`);
      if (!canvasShows) continue;
      const spread = Number.parseInt(key, 10);
      const live = overlay?.querySelector(`.page-face--${key.split(":")[1]}`);
      if (spread === LIBRARY) {
        // Only a wall that is on the page can be seen to jump.
        const wall = live?.querySelector("[data-wall]") ? wallPhase(live) : null;
        if (wall !== null && Math.abs(wall - shot.wall) > 1e-6) {
          report(
            `${where} snaps the wall ${wall.toFixed(4)} -> ${shot.wall.toFixed(4)}`,
          );
        }
        const filter = media.readFilterForTest();
        if (shot.filter !== filter) {
          report(`${where} shows ${key} under filter ${shot.filter}, not ${filter}`);
        }
      }
      if (NOTES[spread]) {
        const note =
          notes.getPersistentInteractionSnapshot(NOTES[spread]!).openKey ?? "none";
        if (shot.note !== note) {
          report(`${where} shows ${key} with note ${shot.note}, not ${note}`);
        }
      }
    }
  };

  /** Lets `count` frames pass: timers, promises, React, then the scene. */
  const pass = async (count: number) => {
    for (let i = 0; i < count; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(16);
      });
      if (hidden && frames % 4) {
        frames += 1; // HiddenTicker steps the scene at 66 ms
        continue;
      }
      await act(async () => {
        frame();
        await Promise.resolve();
      });
    }
  };

  const stage = () => view.container.querySelector<HTMLElement>(".bstage")!;
  const button = (name: string) =>
    [...view.container.querySelectorAll("button")].find(
      (candidate) => candidate.getAttribute("aria-label") === name,
    )!;
  const busy = () => stage().getAttribute("aria-busy") === "true";
  // The scene is up: the canvas alone may be mounted ahead of it.
  const open = () => scene() !== null;
  const have = () => [...KEYS].filter((key) => pictureOf(key));
  const current = () => scene()?.current ?? null;

  return {
    act: async (step: () => void) => {
      await act(async () => {
        step();
        await Promise.resolve();
      });
    },
    host: () => host,
    view,
    pass,
    stage,
    button,
    busy,
    open,
    have,
    current,
    scene,
    problems,
    captures,
    journal,
    settled,
    chance,
    pictureOf,
    /** Where the live wall stands in its loop. */
    wall: () => wallPhase(view.container.querySelector(".bstage__spread")!),
    loading: () => view.container.querySelector(".entry-loader") !== null,
    setFilter: media.setLibraryFilter,
    toggleNote: (spread: number) =>
      notes.togglePersistentInteractionOpenKey(NOTES[spread]!, "a-note"),
    hide: (next: boolean) => {
      hidden = next;
      if (!next) {
        const due = parkedFrames;
        parkedFrames = [];
        due.forEach((callback) => setTimeout(() => callback(0), 16));
      }
      document.dispatchEvent(new Event("visibilitychange"));
    },
    until: async (done: () => boolean, limit = 1500) => {
      for (let i = 0; i < limit; i += 1) {
        if (done()) return i;
        await pass(1);
      }
      return -1;
    },
  };
}

export type Book = Awaited<ReturnType<typeof openBook>>;

export function tap(book: Book, name: string) {
  const target = book.button(name);
  if (!target || target.hasAttribute("disabled")) return;
  const pointer = { button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true };
  fireEvent.pointerDown(target, pointer);
  fireEvent.pointerUp(target, pointer);
  fireEvent.click(target, { button: 0, detail: 1 });
}

export const key = (name: string, up = false) =>
  up ? fireEvent.keyUp(window, { key: name }) : fireEvent.keyDown(window, { key: name });
