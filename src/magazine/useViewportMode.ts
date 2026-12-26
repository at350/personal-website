import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  BOOK_HARD_MIN,
  HOVER_NONE,
  POINTER_COARSE,
  REDUCED_MOTION,
  STORAGE_KEY,
  isTouchPrimary,
  mediaMatches,
  resolveViewMode,
  storedPreference,
  viewportWidth,
  type ViewMode,
} from "./viewMode";

export {
  BOOK_HARD_MIN,
  BOOK_MIN_WIDTH,
  autoMode,
  isTouchPrimary,
  resolveViewMode,
} from "./viewMode";
export type { ViewMode } from "./viewMode";

/** The OS setting can change while the issue is open, so this tracks it rather
    than sampling it once at mount. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => mediaMatches(REDUCED_MOTION));
  useEffect(() => {
    const query = window.matchMedia(REDUCED_MOTION);
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return reduced;
}

/* What the reader chose when the browser would not store it (site data
   blocked, or the store full). Each route asks for the view afresh, so without
   this the choice would be lost on the way from one to the next. */
let unstored: { mode: ViewMode | null } | null = null;

const chosenPreference = () => (unstored ? unstored.mode : storedPreference());

function writePreference(mode: ViewMode | null) {
  try {
    if (mode) localStorage.setItem(STORAGE_KEY, mode);
    else localStorage.removeItem(STORAGE_KEY);
    unstored = null;
  } catch {
    unstored = { mode };
  }
}

/** Hover and pointer can change independently (a trackpad on an iPad). */
export function useTouchPrimary(): boolean {
  const [hoverNone, setHoverNone] = useState(() => mediaMatches(HOVER_NONE));
  const [pointerCoarse, setPointerCoarse] = useState(() =>
    mediaMatches(POINTER_COARSE),
  );
  useEffect(() => {
    const hover = window.matchMedia(HOVER_NONE);
    const pointer = window.matchMedia(POINTER_COARSE);
    const syncHover = () => setHoverNone(hover.matches);
    const syncPointer = () => setPointerCoarse(pointer.matches);
    syncHover();
    syncPointer();
    hover.addEventListener("change", syncHover);
    pointer.addEventListener("change", syncPointer);
    return () => {
      hover.removeEventListener("change", syncHover);
      pointer.removeEventListener("change", syncPointer);
    };
  }, []);
  return isTouchPrimary(hoverNone, pointerCoarse);
}

/* A screen can have the room for the book and the browser still be unable to
   show it: no WebGL, or a connection that dropped before the book's code was
   down. The visit then goes on in the reader. Nothing is stored, so the next
   one tries again. */
let bookRefused = false;
const refusalWatchers = new Set<() => void>();
const isBookRefused = () => bookRefused;

export function refuseBook() {
  bookRefused = true;
  refusalWatchers.forEach((notify) => notify());
}

function watchRefusal(notify: () => void) {
  refusalWatchers.add(notify);
  return () => {
    refusalWatchers.delete(notify);
  };
}

export interface ViewportMode {
  mode: ViewMode;
  setPreference: (mode: ViewMode | null) => void;
  /** Whether the reader could have the book by asking for it: this screen
      can hold it, and nothing has shown that this browser cannot draw it. */
  canOpenBook: boolean;
}

/** Which experience to render, honoring viewport, reduced motion, and a
    persisted override. */
export function useViewportMode(): ViewportMode {
  const reducedMotion = usePrefersReducedMotion();
  const touchPrimary = useTouchPrimary();
  const [override, setOverride] = useState<ViewMode | null>(chosenPreference);
  const [width, setWidth] = useState(viewportWidth);
  const refused = useSyncExternalStore(watchRefusal, isBookRefused, isBookRefused);

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const setPreference = useCallback((mode: ViewMode | null) => {
    setOverride(mode);
    writePreference(mode);
  }, []);

  const mode = resolveViewMode(override, reducedMotion, width, touchPrimary);
  return {
    mode: refused && mode === "book" ? "reader" : mode,
    setPreference,
    canOpenBook: width >= BOOK_HARD_MIN && !refused,
  };
}
