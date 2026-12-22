/* Which of the three views a visitor gets, and nothing else: no React, no
   imports. The app asks through useViewportMode.ts; the boot script in the
   page's head (src/boot.ts) asks before the app has even downloaded, so it
   can fetch that view's code first. Both compile from this file. */

/** "book": the WebGL spread, two pages at a time. "single": the same pages
    turned one at a time by touch. "reader": the whole issue as a stack, no
    page turn at all. */
export type ViewMode = "book" | "single" | "reader";

export const STORAGE_KEY = "fn-view";
/** Below this the book's two pages are too narrow to read. */
export const BOOK_MIN_WIDTH = 900;
/** An explicit user preference may open the book on somewhat smaller screens. */
export const BOOK_HARD_MIN = 700;

export const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
export const HOVER_NONE = "(hover: none)";
export const POINTER_COARSE = "(pointer: coarse)";

const isViewMode = (value: unknown): value is ViewMode =>
  value === "book" || value === "single" || value === "reader";

export function storedPreference(): ViewMode | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isViewMode(stored) ? stored : null;
  } catch {
    // Safari with site data blocked throws on access rather than returning null.
    return null;
  }
}

/** Phones, iPads, and other coarse pointers: a hover query or a pointer
    query is enough. Either one changing (a trackpad connecting) re-runs. */
export function isTouchPrimary(hoverNone: boolean, pointerCoarse: boolean): boolean {
  return hoverNone || pointerCoarse;
}

/** What a visitor gets before expressing a preference. */
export function autoMode(
  reducedMotion: boolean,
  width: number,
  touchPrimary = false,
): ViewMode {
  if (reducedMotion) return "reader";
  if (touchPrimary) return "single";
  return width >= BOOK_MIN_WIDTH ? "book" : "single";
}

/** A stored preference is honored except where the screen cannot hold it:
    the book needs room, while single and reader fit anything. */
export function resolveViewMode(
  override: ViewMode | null,
  reducedMotion: boolean,
  width: number,
  touchPrimary = false,
): ViewMode {
  if (override === "book") {
    return width >= BOOK_HARD_MIN
      ? "book"
      : autoMode(reducedMotion, width, touchPrimary);
  }
  if (override === "single" || override === "reader") return override;
  return autoMode(reducedMotion, width, touchPrimary);
}

export const mediaMatches = (query: string): boolean =>
  typeof window !== "undefined" && window.matchMedia(query).matches;

export const viewportWidth = (): number =>
  typeof window === "undefined" ? BOOK_MIN_WIDTH : window.innerWidth;

/** The view this visitor opens on, read from the browser as it stands. */
export function currentViewMode(): ViewMode {
  return resolveViewMode(
    storedPreference(),
    mediaMatches(REDUCED_MOTION),
    viewportWidth(),
    isTouchPrimary(mediaMatches(HOVER_NONE), mediaMatches(POINTER_COARSE)),
  );
}
