/* ————— The mosaic's shared clock —————

   The library wall drifts as real DOM, but the book turns paper with a still
   texture rasterized from the capture farm's copy of each face, and that copy
   stands still (a column mid-flight rasterizes badly). Left alone the two
   disagree the moment the canvas takes the stage — the page tilts or flips
   and every column snaps back to where it started.

   So the book holds the drift. Before the canvas replaces the live page it
   calls `holdMosaicDrift`: each live column pauses where it is, its place in
   the loop is written onto the farm's copy as a fixed offset, and the spread
   is recaptured — the texture now shows exactly what the reader was looking
   at. When the live page returns, `releaseMosaicDrift` lets the columns move
   on from that same place, so the hand-back is seamless too.

   Pages outside the book (the reader, the phone view) never hold, so their
   walls simply drift.

   The reader can also stop the wall (WCAG 2.2.2). That pause is theirs, not
   the book's: it outlasts every hold and release until they lift it.

   The phone view keeps the pages near the open one mounted, out of sight. A
   wall on one of those waits where it is until its page is turned to: left
   running, it kept the phone awake behind the resume and the letters.

   A column also waits while the keyboard is on one of its plates, moved along
   its loop until that plate is in the window (WCAG 2.4.7). The browser cannot
   do that: it scrolls the column to where the plate is, the drift carries the
   plate off again, and the scroll stays behind for good. */

import { useSyncExternalStore } from "react";

interface TrackEntry {
  track: HTMLElement;
  /** Filter, face and column: a column's place in its own loop. */
  key: string;
  /** The middle column runs its loop backwards. */
  reverse: boolean;
  /** The phone's sheet this column is printed on, if it is on one. */
  sheet: HTMLElement | null;
  /** The keyboard is on one of its plates. */
  visited: boolean;
}

/** Room left above and below a plate the keyboard is on, in px: a phone's
    window fades its first and last 26. */
const PLATE_MARGIN = 28;

let held = false;
/** The reader's own pause, shared by every wall. */
let paused = false;
const pauseListeners = new Set<() => void>();
/** True while a live column has moved since the farm's copy was last set. */
let advanced = false;
/** Loop position, 0–1, of every column the book has held. */
const phases = new Map<string, number>();
/** The same while the book is away: its textures outlive it, and still show
    every column where it was last held. */
let printed: ReadonlyMap<string, number> = new Map();
const liveTracks = new Set<TrackEntry>();
const farmTracks = new Set<TrackEntry>();

function driftAnimation(track: HTMLElement): Animation | null {
  if (typeof track.getAnimations !== "function") return null;
  return track.getAnimations()[0] ?? null;
}

function loopDuration(animation: Animation): number | null {
  const duration = animation.effect?.getComputedTiming().duration;
  return typeof duration === "number" && duration > 0 ? duration : null;
}

/** Where in its loop a live column stands, 0 up to (not including) 1. */
function loopPhase(animation: Animation): number | null {
  const time = animation.currentTime;
  const duration = loopDuration(animation);
  if (typeof time !== "number" || duration === null) return null;
  return (((time % duration) + duration) % duration) / duration;
}

const outOfSight = (entry: TrackEntry) => entry.sheet?.dataset.role === "idle";

/** Runs a live column, unless something wants it still. */
function runLiveTrack(entry: TrackEntry, animation: Animation) {
  if (held || paused || entry.visited || outOfSight(entry)) {
    animation.pause();
    return;
  }
  animation.play();
  advanced = true;
}

/** Follows a phone's sheet in and out of sight. Returns the way to stop. */
function followSheet(entry: TrackEntry): () => void {
  if (!entry.sheet || typeof MutationObserver === "undefined") return () => {};
  const observer = new MutationObserver(() => {
    const animation = driftAnimation(entry.track);
    if (animation) runLiveTrack(entry, animation);
  });
  observer.observe(entry.sheet, { attributeFilter: ["data-role"] });
  return () => observer.disconnect();
}

/** How far a column must have travelled, 0 up to `loop`, to show a whole plate:
    as near as possible to where it is now. One taller than the window shows
    its top. All in px down the column's first copy. */
export function travelToShow(
  travelled: number,
  plate: { top: number; height: number },
  frame: number,
  loop: number,
): number {
  const room = Math.max(0, Math.min(PLATE_MARGIN, (frame - plate.height) / 2));
  const latest = Math.max(0, plate.top - room);
  const earliest = Math.min(latest, plate.top + plate.height + room - frame);
  return Math.min(Math.max(travelled, earliest, 0), latest, loop - 1);
}

/** Brings the plate the keyboard is on into its column's window. */
function showPlate(entry: TrackEntry, plate: Element) {
  const { track } = entry;
  const frame = track.parentElement;
  const twin = track.querySelector<HTMLElement>('[data-copy="1"]');
  const animation = driftAnimation(track);
  const duration = animation && loopDuration(animation);
  const phase = animation && loopPhase(animation);
  if (!frame || !twin || !animation || !duration || phase === null) return;
  frame.scrollTop = 0;
  const loop = twin.offsetTop;
  if (loop <= 0) return;
  // The book sets its pages at one size and scales them to the window.
  const run = track.getBoundingClientRect();
  const scale = run.height / track.offsetHeight || 1;
  const { top, height } = plate.getBoundingClientRect();
  const travelled = (entry.reverse ? 1 - phase : phase) * loop;
  const next = travelToShow(
    travelled,
    { top: (top - run.top) / scale, height: height / scale },
    frame.clientHeight,
    loop,
  );
  if (next !== travelled) {
    const time = (next / loop) * duration;
    // A reversed loop is at its top only at its very end, where the next begins.
    animation.currentTime = entry.reverse ? Math.min(duration - time, duration - 1) : time;
    advanced = true;
  }
  // The page around the wall was scrolled to where the plate used to be.
  plate.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
}

/** Waits for the keyboard while it is in the column. Returns the way to stop. */
function followFocus(entry: TrackEntry): () => void {
  const { track } = entry;
  const frame = track.parentElement;
  const run = () => {
    const animation = driftAnimation(track);
    if (animation) runLiveTrack(entry, animation);
  };
  const onFocus = ({ target }: FocusEvent) => {
    // A press is not the keyboard: the reader sees the plate they pressed.
    if (!(target instanceof Element) || !target.matches(":focus-visible")) return;
    entry.visited = true;
    run();
    showPlate(entry, target);
  };
  const onBlur = () => {
    if (!entry.visited) return;
    entry.visited = false;
    run();
  };
  // Some browsers scroll to a plate only after they have said it has the focus.
  const onScroll = () => {
    if (frame && frame.scrollTop !== 0 && driftAnimation(track)) frame.scrollTop = 0;
  };
  track.addEventListener("focusin", onFocus);
  track.addEventListener("focusout", onBlur);
  frame?.addEventListener("scroll", onScroll);
  return () => {
    track.removeEventListener("focusin", onFocus);
    track.removeEventListener("focusout", onBlur);
    frame?.removeEventListener("scroll", onScroll);
  };
}

/** The farm's copy, set to the frame the keyframes would show at `phase`. */
export function mosaicOffset(phase: number, reverse: boolean): string {
  const travelled = reverse ? (1 - phase) % 1 : phase;
  if (travelled === 0) return "";
  return `translateY(calc((-50% - var(--mosaic-gap) / 2) * ${travelled}))`;
}

function placeFarmTrack(entry: TrackEntry) {
  entry.track.style.transform = mosaicOffset(
    phases.get(entry.key) ?? 0,
    entry.reverse,
  );
}

function placeLiveTrack(entry: TrackEntry) {
  const animation = driftAnimation(entry.track);
  if (!animation) return;
  const duration = loopDuration(animation);
  if (duration !== null) {
    animation.currentTime = (phases.get(entry.key) ?? 0) * duration;
  }
  runLiveTrack(entry, animation);
}

/** A column joins the clock while it loops; the returned call leaves it. */
export function registerMosaicTrack(
  track: HTMLElement,
  key: string,
  reverse: boolean,
  farm: boolean,
): () => void {
  const sheet = track.closest<HTMLElement>(".single__sheet");
  const entry: TrackEntry = { track, key, reverse, sheet, visited: false };
  if (farm) {
    farmTracks.add(entry);
    placeFarmTrack(entry);
    return () => {
      farmTracks.delete(entry);
      track.style.transform = "";
    };
  }
  liveTracks.add(entry);
  placeLiveTrack(entry);
  const unfollowSheet = followSheet(entry);
  const unfollowFocus = followFocus(entry);
  return () => {
    unfollowSheet();
    unfollowFocus();
    liveTracks.delete(entry);
  };
}

/** Pauses the live wall and moves the farm's copy to match it. The caller
    recaptures the spread before the canvas shows it. */
export function holdMosaicDrift(): void {
  held = true;
  for (const entry of liveTracks) {
    const animation = driftAnimation(entry.track);
    if (!animation) continue;
    animation.pause();
    const phase = loopPhase(animation);
    if (phase !== null) phases.set(entry.key, phase);
  }
  advanced = false;
  for (const entry of farmTracks) placeFarmTrack(entry);
}

/** Lets the live wall move on from wherever it was held. */
export function releaseMosaicDrift(): void {
  if (!held) return;
  held = false;
  for (const entry of liveTracks) placeLiveTrack(entry);
}

/** Stops every wall where it stands, or lets it move on from there. */
export function setMosaicPaused(next: boolean): void {
  if (next === paused) return;
  paused = next;
  if (!held) {
    for (const entry of liveTracks) {
      const animation = driftAnimation(entry.track);
      if (animation) runLiveTrack(entry, animation);
    }
  }
  for (const notify of [...pauseListeners]) notify();
}

function subscribePause(listener: () => void): () => void {
  pauseListeners.add(listener);
  return () => pauseListeners.delete(listener);
}

const isPaused = () => paused;

export function useMosaicPaused(): boolean {
  return useSyncExternalStore(subscribePause, isPaused, isPaused);
}

/** Whether the live wall has moved past what the textures show. */
export function mosaicDriftAdvanced(): boolean {
  return advanced;
}

/** The book takes the clock with `hold` and puts every column back where its
    textures show it, the start of its loop the first time. Leaving the book
    hands the clock back, and walls elsewhere start from the beginning. */
export function resetMosaicDrift(hold: boolean): void {
  if (!hold) printed = new Map(phases);
  phases.clear();
  if (hold) printed.forEach((phase, key) => phases.set(key, phase));
  held = hold;
  advanced = false;
  for (const entry of farmTracks) placeFarmTrack(entry);
  for (const entry of liveTracks) placeLiveTrack(entry);
}
