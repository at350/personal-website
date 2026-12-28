/* Live DOM pages → crisp WebGL textures.
   A hidden "farm" renders page faces at a fixed size, faceRaster.ts draws
   each to a canvas at the display's own pixels, and the store hands three.js
   textures to the book. The visible spread is always real DOM — textures only
   ever show while paper is moving.

   The book opens as soon as the faces it opens on are captured. The others
   follow while the reader is at rest, nearest first; a turn or a mode that
   needs one sooner asks for it (pageFaces.ts knows which). A window made
   larger, or moved to a sharper display, has them drawn again the same way. */

import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { FACES, type PageSide } from "@/magazine/folio";
import { ISSUE } from "@/magazine/issue-map";
import { PageFace, hasPageFace } from "@/magazine/PageFace";
import { savesData } from "@/lib/dataSaver";
import { isOffPage, rasterizeFace, type FaceRasterOptions } from "./faceRaster";
import {
  ALL_PAGE_KEYS,
  facesByDistance,
  pageKey,
  spreadFaces,
} from "./pageFaces";

export { ALL_PAGE_KEYS, pageKey };

export const CAPTURE_W = 640;
export const CAPTURE_H = (CAPTURE_W * 4) / 3;

export function pageRasterLayout(visiblePageWidth: number) {
  return {
    pageWidth: CAPTURE_W,
    pageHeight: CAPTURE_H,
    spreadWidth: CAPTURE_W * 2,
    scale: visiblePageWidth / CAPTURE_W,
  };
}

/** The farm lays pages out at CAPTURE_W CSS pixels, but the texture must hold
    exactly the DEVICE pixels the page occupies on screen. A fixed capture
    ratio leaves the texture minified at rest (GPU trilinear softens the type,
    so a settled WebGL page reads gray and fuzzy next to its DOM twin — the
    handoff pops like a refresh). Matching the display footprint makes the
    resting texture map 1:1 and the swap pixel-invisible. */
let captureDisplayWidth = CAPTURE_W;

export function setCaptureDisplayWidth(visiblePageWidth: number) {
  if (Number.isFinite(visiblePageWidth) && visiblePageWidth > 0) {
    captureDisplayWidth = visiblePageWidth;
  }
}

export function capturePixelRatio(
  displayWidth = captureDisplayWidth,
  devicePixelRatio = typeof window !== "undefined"
    ? window.devicePixelRatio || 1
    : 1,
): number {
  const ratio = (displayWidth * Math.min(devicePixelRatio, 2)) / CAPTURE_W;
  return Math.min(3, Math.max(0.5, ratio));
}

/* Rasters only: three.js arrives with the scene chunk while the first of these
   are being drawn, and pageTextureStore.ts wraps them for the GPU over there. */
const cache = new Map<string, HTMLCanvasElement>();
/** The pixel ratio each face in the store was drawn at. */
const drawnAt = new Map<string, number>();
let releaseTexture: (canvas: HTMLCanvasElement) => void = () => {};
/** Faces that have not come out whole, and how often each has been tried: a
    line that drops for a moment takes fonts and pictures with it, or the whole
    page. The background draws them again (`facesToWarm`). Back at 0, what one of
    them lacked has come since. */
const unfinished = new Map<string, number>();
/** What became of a capture: a picture in the store, none worth keeping, or a
    book that left the page before there was one. */
type Outcome = "kept" | "failed" | "gone";
const inFlight = new Map<string, Promise<Outcome>>();
const spreadRefreshes = new Map<number, Promise<boolean>>();
const requestedSpreadRevisions = new Map<number, number>();
const capturedSpreadRevisions = new Map<number, number>();
let textureEpoch = 0;
const listeners = new Set<() => void>();

const IMAGE_PLACEHOLDER =
  "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";

export interface TextureProgress {
  loaded: number;
  total: number;
}

export function getPageCanvas(key: string): HTMLCanvasElement | null {
  return cache.get(key) ?? null;
}

/** The GPU side registers here to free a page's texture once its raster has
    been replaced or dropped. */
export function onPageCanvasRetired(fn: (canvas: HTMLCanvasElement) => void) {
  releaseTexture = fn;
}

export function onTexturesChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Whether every one of these faces can be shown. */
export function pageTexturesReady(keys: readonly string[]): boolean {
  return keys.every((key) => cache.has(key));
}

export function getTextureProgress(
  keys: readonly string[] = ALL_PAGE_KEYS,
): TextureProgress {
  return {
    loaded: keys.filter((key) => cache.has(key)).length,
    total: keys.length,
  };
}

/* ————— The farm's roster —————
   A face joins the farm the first time it is captured and stays, so a later
   recapture reads a page that kept up with the live one. */

let farmsStanding = 0;
let roster: readonly string[] = [];
/** The faces the farm has actually put in the document. */
let seated: ReadonlySet<string> = new Set();
const rosterListeners = new Set<() => void>();
const awaitingSeat = new Set<() => void>();

const readRoster = () => roster;

function onRosterChange(listener: () => void): () => void {
  rosterListeners.add(listener);
  return () => rosterListeners.delete(listener);
}

function joinFarm(keys: readonly string[]) {
  const joined = ALL_PAGE_KEYS.filter(
    (key) => roster.includes(key) || keys.includes(key),
  );
  if (joined.length === roster.length) return;
  roster = joined;
  rosterListeners.forEach((notify) => notify());
}

/** The farm committed these faces, or was taken down with none. */
function seatFaces(keys: readonly string[]) {
  seated = new Set(keys);
  const waiting = Array.from(awaitingSeat);
  awaitingSeat.clear();
  waiting.forEach((wake) => wake());
}

/** The farm's copy of a face, mounted on first use. Null when there is no
    farm to mount it: the book has left the page. */
async function farmFace(key: string): Promise<HTMLElement | null> {
  for (;;) {
    const face = document.querySelector<HTMLElement>(
      `[data-capture-key="${CSS.escape(key)}"]`,
    );
    if (face || farmsStanding === 0 || seated.has(key)) return face;
    const seat = new Promise<void>((resolve) => awaitingSeat.add(resolve));
    joinFarm([key]);
    await seat;
  }
}

/* ————— Capture ————— */

/** The farm lives far off-screen, where `loading="lazy"` sources never start
    loading — captured pages would keep their skeleton state forever. Promote
    them to eager and wait (bounded) for the pixels before rasterizing. The
    library's wall runs on past its page: what is down there drifts into view
    later, so it loads as well, after the rest and with nothing waiting. */
const IMAGE_SETTLE_TIMEOUT = 4000;
async function settleImages(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll("img"));
  const page = root.getBoundingClientRect();
  const promote = (image: HTMLImageElement) => {
    if (image.loading === "lazy") image.loading = "eager";
  };
  await Promise.all(
    images.map((image) => {
      if (isOffPage(image, page)) return Promise.resolve();
      promote(image);
      if (image.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const done = () => {
          window.clearTimeout(timer);
          image.removeEventListener("load", done);
          image.removeEventListener("error", done);
          resolve();
        };
        const timer = window.setTimeout(done, IMAGE_SETTLE_TIMEOUT);
        image.addEventListener("load", done);
        image.addEventListener("error", done);
      });
    }),
  );
  images.forEach(promote);
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    const raf = globalThis.requestAnimationFrame;
    if (typeof raf !== "function") {
      resolve();
      return;
    }
    raf(() => raf(() => resolve()));
  });
}

/** Side of the tile a page is folded into. */
const TILE = 128;

/** Whether there is nothing on it: Safari often returns an all-white canvas for
    the clone html-to-image makes. The page is folded into one small tile that
    keeps the darkest of all that lands on it, so a line of small type on an
    otherwise empty page counts too, and only the tile is read back. Reading the
    page's own canvas would move it out of the GPU, and slow its upload into
    WebGL. */
export function canvasLooksBlank(canvas: HTMLCanvasElement): boolean {
  const { width, height } = canvas;
  if (!width || !height) return true;
  try {
    const tile = document.createElement("canvas");
    tile.width = tile.height = TILE;
    const context = tile.getContext("2d");
    if (!context) return false;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, TILE, TILE);
    context.globalCompositeOperation = "darken";
    for (let y = 0; y < height; y += TILE) {
      for (let x = 0; x < width; x += TILE) context.drawImage(canvas, -x, -y);
    }
    return context.getImageData(0, 0, TILE, TILE).data.every((value) => value >= 250);
  } catch {
    // A tainted canvas still holds pixels; we just cannot inspect them.
    return false;
  }
}

/** Some pages go on changing once they mount: the library measures its wall,
    then shows each thumbnail as it loads. Those get a frame to settle, their
    pictures, and a frame to show them. Any other page is final as it stands,
    and the rasterizer fetches the pictures it needs itself. */
async function settleFace(face: HTMLElement, key: string): Promise<void> {
  if (!ISSUE[Number.parseInt(key, 10)]?.settlesAfterMount) return;
  await nextPaint();
  await settleImages(face);
  await nextPaint();
}

interface Drawing {
  canvas: HTMLCanvasElement;
  /** What is wrong with it: a font or a picture is missing, or there is
      nothing on it at all. */
  flaw: "gaps" | "blank" | null;
  /** Whether anything it lacks came after all, once that is known. */
  completed?: Promise<boolean>;
}

async function rasterize(face: HTMLElement, pixelRatio: number): Promise<Drawing> {
  const options: FaceRasterOptions = {
    pixelRatio,
    width: CAPTURE_W,
    height: CAPTURE_H,
    backgroundColor: "#ffffff",
    imagePlaceholder: IMAGE_PLACEHOLDER,
  };
  try {
    const missing: (Promise<string> | undefined)[] = [];
    const canvas = await rasterizeFace(face, {
      ...options,
      onMissing: (file) => {
        missing.push(file);
      },
    });
    if (!canvasLooksBlank(canvas)) {
      if (missing.length === 0) return { canvas, flaw: null };
      const files = Promise.allSettled(missing.filter((file) => file !== undefined));
      const completed = files.then((all) => all.some(({ status }) => status === "fulfilled"));
      return { canvas, flaw: "gaps", completed };
    }
  } catch (error) {
    if (import.meta.env.DEV && !import.meta.env.TEST) {
      console.warn("The page rasterizer failed; trying html-to-image.", error);
    }
  }

  const { rasterizeWithHtmlToImage } = await import("./htmlToImageRaster");
  await document.fonts.ready;
  await nextPaint();
  await settleImages(face);
  let canvas = await rasterizeWithHtmlToImage(face, options);
  if (canvasLooksBlank(canvas)) {
    await nextPaint();
    canvas = await rasterizeWithHtmlToImage(face, options);
  }
  return { canvas, flaw: canvasLooksBlank(canvas) ? "blank" : null };
}

function blankPaper(): HTMLCanvasElement {
  const ratio = capturePixelRatio();
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(CAPTURE_W * ratio);
  canvas.height = Math.round(CAPTURE_H * ratio);
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

/** Longer than faceRaster.ts gives anything it waits for. The fallback it
    hands over to has no limits of its own. */
const DRAW_DEADLINE = 30_000;

function inTime<T>(drawing: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    let timer: number;
    const arm = () => {
      timer = window.setTimeout(() => {
        // A tab nobody sees gets no frames, and the fallback waits for some.
        if (document.hidden) arm();
        else reject(new Error("The page took too long to draw."));
      }, DRAW_DEADLINE);
    };
    arm();
    void drawing.then(resolve, reject).finally(() => window.clearTimeout(timer));
  });
}

/** The face drawn, or null when it could not be. */
async function drawFace(
  face: HTMLElement,
  key: string,
): Promise<(Drawing & { ratio: number }) | null> {
  try {
    await settleFace(face, key);
    const ratio = capturePixelRatio();
    return { ...(await inTime(rasterize(face, ratio))), ratio };
  } catch {
    if (import.meta.env.DEV && !import.meta.env.TEST) {
      console.warn(`Page texture capture failed: ${key}`);
    }
    return null;
  }
}

/** Puts a picture on the mesh, and frees the one it replaces. */
function keep(key: string, canvas: HTMLCanvasElement, ratio: number) {
  const replaced = cache.get(key);
  cache.set(key, canvas);
  drawnAt.set(key, ratio);
  listeners.forEach((fn) => fn());
  if (replaced) releaseTexture(replaced);
}

/** Draws a face afresh, whether or not the store has it. */
function capture(key: string): Promise<Outcome> {
  const existing = inFlight.get(key);
  if (existing) return existing;

  const epoch = textureEpoch;
  const task = (async (): Promise<Outcome> => {
    for (;;) {
      const face = await farmFace(key);
      if (!face) return "gone";
      const drawing = await drawFace(face, key);
      // The book left the page meanwhile, and a face outside the document has
      // no styles to draw. If the book is already back, its farm has another.
      if (!face.isConnected) continue;
      if (epoch !== textureEpoch) return "gone";
      if (drawing && !drawing.flaw) unfinished.delete(key);
      else unfinished.set(key, (unfinished.get(key) ?? 0) + 1);
      void drawing?.completed?.then((came) => {
        if (came && epoch === textureEpoch) drawAgainFirst(key);
      });
      // A page with a hole in it is still what the live one looks like. A
      // blank one is not, so whatever is on the mesh is better.
      if (!drawing || (drawing.flaw === "blank" && cache.has(key))) return "failed";
      keep(key, drawing.canvas, drawing.ratio);
      return "kept";
    }
  })().finally(() => {
    inFlight.delete(key);
  });

  inFlight.set(key, task);
  return task;
}

/** Captures a face somebody is waiting for, unless the store has it. */
async function show(key: string): Promise<void> {
  // One already on its way may be the background's or a recapture's. Those are
  // allowed to come to nothing; this is not.
  while (inFlight.has(key)) await inFlight.get(key);
  if (cache.has(key)) return;
  // White paper counts as a picture: the entry screen must never trap a reader
  // because one page would not be drawn.
  if ((await capture(key)) === "failed" && !cache.has(key)) keep(key, blankPaper(), capturePixelRatio());
}

/** Captures these faces now, two at a time to limit main-thread spikes, for as
    long as they are wanted. Resolves true once every one can be shown. */
async function captureFaces(
  keys: readonly string[],
  wanted: () => boolean = () => true,
): Promise<boolean> {
  const missing = ALL_PAGE_KEYS.filter(
    (key) => keys.includes(key) && !cache.has(key),
  );
  // Mounted together, so all of their pictures are on the way at once.
  joinFarm(missing);
  let next = 0;
  const worker = async () => {
    while (next < missing.length && wanted()) {
      const key = missing[next]!;
      next += 1;
      await show(key);
    }
  };
  await Promise.all([worker(), worker()]);
  return pageTexturesReady(keys);
}

let callOff = () => {};

/** Captures these faces ahead of the background. The reader goes to one place
    at a time, so asking for others, or for none, calls off whatever was asked
    for before. That resolves false there and then: a face already being drawn
    is still finished and kept, but nobody waits for it. */
export function requestPageTextures(keys: readonly string[]): Promise<boolean> {
  callOff();
  return new Promise((resolve, reject) => {
    let wanted = true;
    callOff = () => {
      wanted = false;
      resolve(false);
    };
    captureFaces(keys, () => wanted).then(resolve, reject);
  });
}

/* ————— Warming —————
   Faces nobody has asked for yet are captured one at a time while the book is
   at rest, so that by the time a turn wants one it is already there. */

/** Faces mounted ahead of the one being drawn: their pictures travel while
    this one takes the main thread. */
const WARM_AHEAD = 3;
/** The longest a capture waits for the browser to be idle. */
const WARM_IDLE_TIMEOUT = 400;
/** How long the book goes on easing after the pointer last moved it. By then
    under a fiftieth of the way is left, too little for a late frame to show. */
const EASING = 800;
/** How often a face that does not come out whole is tried in all. */
const TRIES = 3;
/** How long the background waits after one that did not, in case the line is
    down: twice as long each time in a row, up to the last. */
const FIRST_PAUSE = 1_000;
const LAST_PAUSE = 30_000;

let restingSpread = 0;
let warmingAllowed = false;
let easedAt = 0;
let warming = false;
let pause = FIRST_PAUSE;
let resumeWarming: (() => void) | null = null;

/** Paper in motion needs the main thread to itself, so the stage says when
    the background may work. */
export function allowTextureWarming(allowed: boolean) {
  warmingAllowed = allowed;
  if (!allowed) return;
  resumeWarming?.();
  resumeWarming = null;
  void warmFaces();
}

/** The pointer just moved the book: a capture now would be seen as a hitch. */
export function deferTextureWarming() {
  easedAt = performance.now() + EASING;
}

/** Points the background at the spread being read; nearest faces go first. */
export function prefetchAround(spread: number) {
  restingSpread = spread;
}

/** Resolves when the book is at rest and the browser has time to spare. */
async function restfulMoment(): Promise<void> {
  const easing = () => easedAt - performance.now();
  do {
    while (!warmingAllowed) {
      await new Promise<void>((resolve) => {
        resumeWarming = resolve;
      });
    }
    await new Promise<void>((resolve) => {
      if (easing() > 0) {
        window.setTimeout(resolve, easing());
      } else if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(() => resolve(), { timeout: WARM_IDLE_TIMEOUT });
      } else {
        window.setTimeout(resolve, 32);
      }
    });
  } while (!warmingAllowed || easing() > 0);
}

let lineIsBack = () => {};

/** A face was drawn with a hole in it, and what belongs there is here now. It
    may well be the page being read. */
function drawAgainFirst(key: string) {
  if (!unfinished.has(key)) return;
  unfinished.set(key, 0);
  lineIsBack();
  if (warmingAllowed) void warmFaces();
}

/** Resolves when it is worth asking the network again. */
function lineBack(): Promise<void> {
  const patience = pause;
  pause = Math.min(pause * 2, LAST_PAUSE);
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = window.setTimeout(done, patience);
    window.addEventListener("online", done);
    lineIsBack = done;
  });
}

/** How far a page's picture may be from the size it is shown at: a few pixels
    more or less in a window do not show. */
const SIZE_SLACK = 0.01;

/** Whether the page is shown at another size than its picture was drawn for:
    the book's window changed, or went to another display. */
function outgrown(key: string): boolean {
  const ratio = drawnAt.get(key);
  return ratio !== undefined && Math.abs(capturePixelRatio() / ratio - 1) > SIZE_SLACK;
}

/** Has the background draw such pages again. Until each is done, the paper
    keeps the picture it has. */
function redrawOutgrown() {
  if (!ALL_PAGE_KEYS.some((key) => cache.has(key) && outgrown(key))) return;
  // A window being dragged larger passes through many sizes on its way.
  deferTextureWarming();
  if (warmingAllowed) void warmFaces();
}

/** Calls back when the display's pixels change size under the book, which
    a move to another screen does without a resize. */
function watchDisplay(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  let query: MediaQueryList | undefined;
  const changed = () => {
    listen();
    onChange();
  };
  // The query holds for one ratio only, so each change needs the next one.
  const listen = () => {
    query?.removeEventListener("change", changed);
    query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener("change", changed);
  };
  listen();
  return () => query?.removeEventListener("change", changed);
}

/** What is left to capture, nearest to the reader first. Faces that have been
    tried already come after those that have not, but one that can be finished
    now comes before them all. For a reader who saves data,
    only what the next turn can show. */
function facesToWarm(): string[] {
  const tries = (key: string) => unfinished.get(key) ?? 0;
  const turn = (key: string) => (unfinished.get(key) === 0 ? -1 : tries(key));
  const sparing = savesData();
  const isNext = (key: string) => Math.abs(parseInt(key, 10) - restingSpread) <= 1;
  return facesByDistance(restingSpread)
    .filter((key) => !sparing || isNext(key))
    .filter((key) => tries(key) < TRIES && (unfinished.has(key) || !cache.has(key) || outgrown(key)))
    .sort((a, b) => turn(a) - turn(b));
}

async function warmFaces(): Promise<void> {
  if (warming) return;
  warming = true;
  try {
    for (;;) {
      await restfulMoment();
      const missing = facesToWarm();
      const key = missing[0];
      if (!key || farmsStanding === 0) return;
      // Each page is mounted in a moment of its own: laid out together, they
      // hold the book up for longer than anything else here.
      const [unseated, another] = missing
        .slice(0, WARM_AHEAD)
        .filter((face) => !roster.includes(face));
      if (unseated) joinFarm([unseated]);
      if (another) continue;
      const face = await farmFace(key);
      if (!face) return;
      // The network wait comes before the second rest check, so a capture
      // whose pictures land mid-turn still waits for the paper to settle.
      await settleImages(face);
      await restfulMoment();
      // The reader may have turned to pages that matter more by now.
      if (facesToWarm()[0] !== key) continue;
      if ((await capture(key)) === "gone") return;
      if (unfinished.has(key)) await lineBack();
      else pause = FIRST_PAUSE;
    }
  } finally {
    warming = false;
  }
}

/** Re-rasterize both faces of a spread whose DOM content changed while the
    book is open (e.g. a library filter chip). Callers can await the returned
    promise before launching paper so the moving face never uses stale DOM. */
export function refreshSpreadTextures(spread: number): Promise<boolean> {
  const nextRevision = (requestedSpreadRevisions.get(spread) ?? 0) + 1;
  requestedSpreadRevisions.set(spread, nextRevision);
  const existing = spreadRefreshes.get(spread);
  if (existing) return existing;

  const refresh = (async () => {
    while (true) {
      const revision = requestedSpreadRevisions.get(spread) ?? 0;
      const outcomes = await Promise.all(
        spreadFaces(spread).map((key) => {
          const pending = inFlight.get(key);
          return pending ? pending.then(() => capture(key)) : capture(key);
        }),
      );
      if (outcomes.some((outcome) => outcome !== "kept")) return false;
      capturedSpreadRevisions.set(spread, revision);
      if ((requestedSpreadRevisions.get(spread) ?? 0) === revision) return true;
    }
  })()
    .finally(() => {
      if (spreadRefreshes.get(spread) === refresh) spreadRefreshes.delete(spread);
    });
  spreadRefreshes.set(spread, refresh);
  return refresh;
}

/** A page turn can await this without starting a duplicate capture. */
export function waitForSpreadTextures(spread: number): Promise<boolean> {
  const refresh = spreadRefreshes.get(spread);
  if (refresh) return refresh;
  return Promise.resolve(isSpreadTextureFresh(spread));
}

export function isSpreadTextureFresh(spread: number): boolean {
  return (
    (capturedSpreadRevisions.get(spread) ?? 0) ===
    (requestedSpreadRevisions.get(spread) ?? 0)
  );
}

/** These spreads changed while the book was away, or were being recaptured
    when it left: their pages are captured afresh. */
export function forgetSpreadTextures(spreads: readonly number[]) {
  for (const spread of spreads) {
    for (const key of spreadFaces(spread)) {
      unfinished.delete(key);
      const canvas = cache.get(key);
      if (!canvas) continue;
      cache.delete(key);
      drawnAt.delete(key);
      releaseTexture(canvas);
    }
    capturedSpreadRevisions.set(spread, requestedSpreadRevisions.get(spread) ?? 0);
  }
}

/** Invalidate everything (fonts loaded late, content changed). */
export function dropAllTextures() {
  textureEpoch += 1;
  cache.forEach((canvas) => releaseTexture(canvas));
  cache.clear();
  drawnAt.clear();
  unfinished.clear();
  pause = FIRST_PAUSE;
  spreadRefreshes.clear();
  requestedSpreadRevisions.clear();
  capturedSpreadRevisions.clear();
  listeners.forEach((fn) => fn());
}

/** Exported for the DOM parity regression suite. Production rendering still
 * reaches this component only through CaptureFarm. */
export function FarmFace({
  spread,
  face,
}: {
  spread: number;
  face: PageSide;
}) {
  if (!hasPageFace(spread, face)) return null;
  return (
    <div
      className={`page-face page-face--${face}`}
      data-capture-key={pageKey(spread, face)}
      style={{
        width: CAPTURE_W,
        height: CAPTURE_H,
        position: "relative",
        overflow: "hidden",
        background: "#ffffff",
        containerType: "size",
      }}
    >
      <PageFace spread={spread} side={face} mode="book" />
    </div>
  );
}

/** Clipped to a 1px strip at the origin so Safari still decodes images and
    paints the clone html-to-image reads, without covering the live issue. */
export const CAPTURE_FARM_STYLE = {
  position: "fixed",
  left: 0,
  top: 0,
  width: CAPTURE_W,
  height: 1,
  overflow: "hidden",
  opacity: 0.01,
  pointerEvents: "none",
  zIndex: 0,
} as const;

/** Offscreen live copies of the pages in use, kept out of the a11y tree. */
export function CaptureFarm({
  displayWidth,
  opening,
  onProgress,
  onReady,
}: {
  /** Visible page width in CSS px, so captures match the on-screen device
      pixels exactly (see setCaptureDisplayWidth). */
  displayWidth?: number;
  /** The faces the book opens on, captured before anything else. */
  opening: readonly string[];
  onProgress?: (progress: TextureProgress) => void;
  onReady?: () => void;
}) {
  const faces = useSyncExternalStore(onRosterChange, readRoster, readRoster);

  useLayoutEffect(() => {
    farmsStanding += 1;
    return () => {
      farmsStanding -= 1;
      if (farmsStanding > 0) return;
      roster = [];
      seatFaces([]);
    };
  }, []);
  useLayoutEffect(() => seatFaces(faces), [faces]);

  useEffect(() => {
    if (displayWidth === undefined) return;
    setCaptureDisplayWidth(displayWidth);
    redrawOutgrown();
  }, [displayWidth]);
  useEffect(() => watchDisplay(redrawOutgrown), []);
  useEffect(() => {
    let active = true;
    const report = () => onProgress?.(getTextureProgress(opening));
    const stopReporting = onTexturesChanged(report);
    report();
    void captureFaces(opening).then((ready) => {
      if (!active) return;
      stopReporting();
      if (ready) onReady?.();
    });
    return () => {
      active = false;
      stopReporting();
    };
  }, [onProgress, onReady, opening]);

  return (
    <div
      aria-hidden
      inert
      data-capture-farm=""
      style={CAPTURE_FARM_STYLE}
    >
      {FACES.filter((face) => faces.includes(pageKey(face.spread, face.side))).map(
        (face) => (
          <FarmFace
            key={pageKey(face.spread, face.side)}
            spread={face.spread}
            face={face.side}
          />
        ),
      )}
    </div>
  );
}
