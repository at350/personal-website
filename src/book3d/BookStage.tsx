/* The v2 stage: a WebGL book under a live DOM spread.
   At rest you are reading real HTML. The moment paper moves, the mesh takes
   over with the same rasterized pages, real bend, real light. */

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { useReducedMotion } from "@/lib/useReducedMotion";
import { SPREADS, pageLabel, spreadPages } from "@/magazine/folio";
import {
  canFollow,
  initialEngineState,
  landingSpread,
  reduce,
  type EngineEvent,
} from "@/magazine/engine";
import type { BookMotion } from "./BookScene";
import {
  bookPointerFrame,
  bookRestingShift,
  normalizeBookPointer,
  withinBookRegion,
} from "./bookPose";
import { ALL_PAGE_KEYS, igniteFaces, spreadFaces, turnFaces } from "./pageFaces";
import {
  CaptureFarm,
  allowTextureWarming,
  deferTextureWarming,
  forgetSpreadTextures,
  pageRasterLayout,
  pageTexturesReady,
  getTextureProgress,
  isSpreadTextureFresh,
  prefetchAround,
  refreshSpreadTextures,
  requestPageTextures,
} from "./pageTextures";
import { useStageScene } from "./stageScene";
import { settleOverlay } from "./overlayReadiness";
import { useLibraryFilter } from "@/components/MediaWall";
import {
  holdMosaicDrift,
  mosaicDriftAdvanced,
  releaseMosaicDrift,
  resetMosaicDrift,
  useMosaicPaused,
} from "@/components/mosaicDrift";
import {
  usePersistentInteraction,
  type PersistentInteractionSpread,
} from "@/magazine/persistent-interactions";
import { GridOverlay } from "@/components/furniture/GridOverlay";
import { PageFace, hasPageFace } from "@/magazine/PageFace";
import type { ExperienceMode } from "@/components/ExperienceDock";
import type { IgnitePointerState } from "@/ignite/types";
import type { DriftPointerState } from "@/drift/types";
import { EntryLoader } from "@/components/EntryLoader";
import { SHORTCUT_SHEET_ID, ShortcutSheet } from "@/components/ShortcutSheet";
import "@/styles/book-stage.css";
import "@/styles/drift.css";

/** Names the contents slip for the folio button that opens it. */
const TOC_ID = "bstage-contents";

const TOTAL = SPREADS.length;
type ArrowDirection = -1 | 1;

/** What the pages that can change said when the book was last on the page. The
    reader and the phone view share their notes and chips, and the book's
    textures outlive it. */
const printedContent = new Map<number, unknown>();
/** A recapture that fails this often in a row leaves the last picture on. */
const REFRESH_ATTEMPTS = 2;

interface HeldArrowKeys {
  left: boolean;
  right: boolean;
  active: ArrowDirection | null;
}

const PERSISTENT_SPREAD_INDEX: Record<PersistentInteractionSpread, number> = {
  features: SPREADS.findIndex((def) => def.id === "features"),
  resume: SPREADS.findIndex((def) => def.id === "resume"),
};

/** Margin (px) beyond the paper where hover still flattens the book and a
    pull still starts a turn. */
const GRAB_PAD = 48;
/** Over how long (ms) a hand's speed is measured to tell a flick from a slow
    pull: about as far as the paper trails behind it. */
const FLICK_WINDOW = 90;

/** Where the book lands when a page is let go here at this speed. */
function landingOfPull(
  spread: number,
  edge: "fore" | "back",
  progress: number,
  velocity: number,
): number {
  const events: EngineEvent[] = [
    { type: "DRAG_START", edge },
    { type: "DRAG_MOVE", progress },
    { type: "DRAG_END", velocity: velocity / 3 },
  ];
  return landingSpread(
    events.reduce((state, event) => reduce(state, event, TOTAL), initialEngineState(spread)),
  );
}

function usePageSize() {
  const compute = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // Keep an 80px rail clear on each side when width is the limiting axis.
    // The left rail belongs to the experience dock; the right remains a
    // balanced page-turn gutter so the book never looks pushed off-center.
    const pw = Math.min(0.46 * w, 0.66 * h, (w - 160) / 2);
    return { pw, ph: (pw * 4) / 3 };
  };
  const [size, setSize] = useState(compute);
  useEffect(() => {
    const onResize = () => setSize(compute());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return size;
}

/** Exported so the parity suite can compare the live face with the capture
 * farm face without maintaining a third, test-only rendering path. */
export function OverlayFace({
  spread,
  face,
  showGrid,
}: {
  spread: number;
  face: "verso" | "recto";
  showGrid: boolean;
}) {
  if (!hasPageFace(spread, face)) return <div className="ov-face ov-face--void" />;
  return (
    <div className={`page-face page-face--${face} ov-face ov-face--${face}`}>
      <PageFace spread={spread} side={face} mode="book">
        {showGrid ? <GridOverlay /> : null}
      </PageFace>
    </div>
  );
}

interface BookStageProps {
  targetSpread: number;
  onSpreadSettled?: (index: number) => void;
  experienceMode?: ExperienceMode;
  /** Lets in-stage affordances (Escape, the drift Collect button) hand the
      mode back to the dock's owner. */
  onExperienceModeChange?: (mode: ExperienceMode) => void;
  /** This browser cannot draw the book. */
  onUnavailable?: () => void;
}

type DriftStage = "idle" | "flattening" | "adrift" | "landing";

export function BookStage({
  targetSpread,
  onSpreadSettled,
  experienceMode = "read",
  onExperienceModeChange,
  onUnavailable,
}: BookStageProps) {
  const [state, dispatch] = useReducer(
    (s: ReturnType<typeof initialEngineState>, e: EngineEvent) => reduce(s, e, TOTAL),
    targetSpread,
    initialEngineState,
  );
  const { pw, ph } = usePageSize();
  const [showGrid, setShowGrid] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const tocRef = useRef<HTMLUListElement>(null);
  const tocToggleRef = useRef<HTMLButtonElement>(null);
  /* The keys sheet is stage furniture, not a mode: it opens over ignite and
     drift alike, since those are exactly the moments a hand goes looking for
     the way out. */
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const shortcutSheetRef = useRef<HTMLDialogElement>(null);
  const shortcutToggleRef = useRef<HTMLButtonElement>(null);
  /* The book opens on the pages in front of the reader. Every other page is
     captured behind them, and a turn or a mode that gets there first waits
     for the faces it shows (`showable`). */
  const scene = useStageScene();
  const librarySpread = useMemo(
    () => SPREADS.findIndex((def) => def.id === "library"),
    [],
  );
  const libraryFilter = useLibraryFilter();
  const wallPaused = useMosaicPaused();
  /** What the library's own controls say, all of it printed on the page. */
  const libraryControls = `${libraryFilter}:${wallPaused}`;
  const featuresInteraction = usePersistentInteraction("features");
  const resumeInteraction = usePersistentInteraction("resume");
  const content = useMemo(
    () =>
      new Map<number, unknown>([
        [librarySpread, libraryControls],
        [PERSISTENT_SPREAD_INDEX.features, featuresInteraction.revision],
        [PERSISTENT_SPREAD_INDEX.resume, resumeInteraction.revision],
      ]),
    [featuresInteraction.revision, libraryControls, librarySpread, resumeInteraction.revision],
  );
  const [openingFaces] = useState(() => {
    // Back on the page: only what is no longer true is captured again.
    forgetSpreadTextures(
      Array.from(content.keys()).filter(
        (spread) =>
          !isSpreadTextureFresh(spread) ||
          (printedContent.has(spread) &&
            printedContent.get(spread) !== content.get(spread)),
      ),
    );
    return spreadFaces(targetSpread);
  });
  useEffect(() => {
    content.forEach((said, spread) => printedContent.set(spread, said));
  }, [content]);
  const [textureProgress, setTextureProgress] = useState(() =>
    getTextureProgress(openingFaces),
  );
  const [texturesReady, setTexturesReady] = useState(() =>
    pageTexturesReady(openingFaces),
  );
  /** The canvas has the book on it, so the loader can make way. A reader who
      comes back with the pages and the scene at hand is not shown it again. */
  const [bookDrawn, setBookDrawn] = useState(texturesReady && scene !== null);
  const [textureRefreshPending, setTextureRefreshPending] = useState(false);
  /* A capture can land before React has drawn the stage as waiting for it, and
     then `busy` never visibly changes. This always does, so whatever was held
     back for the capture gets its second try. */
  const [refreshesLanded, noteRefreshLanded] = useReducer(
    (landed: number) => landed + 1,
    0,
  );
  const igniteActive = experienceMode === "ignite";
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [igniteReady, setIgniteReady] = useState(false);
  const igniteReadyRef = useRef(false);
  const [igniteStarted, setIgniteStarted] = useState(false);
  const [igniteComplete, setIgniteComplete] = useState(false);
  const [igniteProgress, setIgniteProgress] = useState(0);
  const [igniteRevision, bumpIgniteRevision] = useReducer(
    (revision: number) => revision + 1,
    0,
  );
  const ignitePointer = useMemo<IgnitePointerState>(
    () => ({
      u: 0.5,
      v: 0.5,
      inside: false,
      pressed: false,
      pointerType: "mouse",
    }),
    [],
  );
  /* Drift never engages under reduced motion: the dock disables the entry,
     and this guard covers a mode arriving by other means. */
  const driftRequested = experienceMode === "drift" && !prefersReducedMotion;
  const [driftStage, setDriftStage] = useState<DriftStage>("idle");
  const driftStageRef = useRef<DriftStage>("idle");
  const driftRequestedRef = useRef(driftRequested);
  useEffect(() => {
    driftStageRef.current = driftStage;
  }, [driftStage]);
  useEffect(() => {
    driftRequestedRef.current = driftRequested;
  }, [driftRequested]);
  const driftAdvanceRef = useRef(false);
  const [driftFloating, setDriftFloating] = useState(false);
  const [driftRevision, bumpDriftRevision] = useReducer(
    (revision: number) => revision + 1,
    0,
  );
  const driftPointer = useMemo<DriftPointerState>(
    () => ({
      x: 0,
      y: 0,
      inside: false,
      pressed: false,
      pointerType: "mouse",
    }),
    [],
  );
  const driftLocked = driftRequested || driftStage !== "idle";
  const modeLocked = igniteActive || driftLocked;
  const textureRefreshesPending = useRef(0);
  const trackTextureRefresh = useCallback((refresh: Promise<boolean>) => {
    textureRefreshesPending.current += 1;
    queueMicrotask(() => setTextureRefreshPending(true));
    void refresh.finally(() => {
      textureRefreshesPending.current = Math.max(
        0,
        textureRefreshesPending.current - 1,
      );
      setTextureRefreshPending(textureRefreshesPending.current > 0);
      noteRefreshLanded();
    });
  }, []);

  /* The library wall drifts as live DOM while its textures stand still
     (mosaicDrift.ts). The book owns that clock: the wall starts at the
     printed position the entry gate captured, and before the canvas takes
     the stage from a drifted wall, the wall is held and the spread
     recaptured at the held offset — or the page tilts or turns with every
     column snapped back to where it began. */
  useLayoutEffect(() => {
    resetMosaicDrift(true);
    return () => resetMosaicDrift(false);
  }, []);
  const failedRefreshes = useRef(new Map<number, number>());
  const refreshSpread = useCallback(
    (spread: number) => {
      const failures = failedRefreshes.current;
      trackTextureRefresh(
        refreshSpreadTextures(spread).then((fresh) => {
          if (fresh) failures.delete(spread);
          else failures.set(spread, (failures.get(spread) ?? 0) + 1);
          return fresh;
        }),
      );
    },
    [trackTextureRefresh],
  );
  /** A spread whose textures show exactly what its live page shows, or as near
      to it as they are going to get. */
  const spreadReady = useCallback(
    (spread: number) =>
      (isSpreadTextureFresh(spread) ||
        (failedRefreshes.current.get(spread) ?? 0) >= REFRESH_ATTEMPTS) &&
      !(spread === librarySpread && mosaicDriftAdvanced()),
    [librarySpread],
  );
  /** Recaptures a spread its textures have fallen behind: a drifted wall is
      held first, and a recapture that failed is tried again. While anything is
      on its way this waits; callers try again when it lands. */
  const catchUp = useCallback(
    (spread: number) => {
      if (textureRefreshesPending.current > 0 || spreadReady(spread)) return;
      if (spread === librarySpread) holdMosaicDrift();
      refreshSpread(spread);
    },
    [librarySpread, refreshSpread, spreadReady],
  );
  /** Whether the canvas can take over from this spread and show these faces
      as they stand, in their own light. If not, whatever is missing is on its
      way when this returns, and callers try again once `busy` clears. */
  const showable = useCallback(
    (spread: number, faces: readonly string[]) => {
      const fresh = spreadReady(spread);
      const captured = pageTexturesReady(faces);
      const lit = scene?.lightTablesReady() ?? false;
      if (!fresh) catchUp(spread);
      if (!captured) trackTextureRefresh(requestPageTextures(faces));
      if (scene && !lit) trackTextureRefresh(scene.loadLightTables().then(() => true));
      return fresh && captured && lit;
    },
    [catchUp, scene, spreadReady, trackTextureRefresh],
  );
  /** A drag that began before its paper could be shown: on a drifted wall
      waiting for its recapture, or towards a page not captured yet. */
  const pendingDrag = useRef<{
    edge: "fore" | "back";
    x: number;
    y: number;
    pointerId: number;
    cancel: () => void;
  } | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const skipRef = useRef<HTMLButtonElement>(null);
  const tapQueue = useRef<ArrowDirection[]>([]);
  const [tapRevision, wakeTapDrain] = useReducer(
    (revision: number) => revision + 1,
    0,
  );
  const heldArrowKeys = useRef<HeldArrowKeys>({
    left: false,
    right: false,
    active: null,
  });
  const [heldDirection, setHeldDirection] = useState<ArrowDirection | null>(null);

  const touchOnly = useMemo(
    () => typeof window !== "undefined" && window.matchMedia("(hover: none)").matches,
    [],
  );

  const motion = useMemo<BookMotion>(
    () => ({
      leaf: null,
      current: targetSpread,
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
      hurried: false,
      sheetEnergy: 0,
      settleHold: 0,
      swapReady: false,
      shift: bookRestingShift(targetSpread, TOTAL, pw),
      turnShift: bookRestingShift(targetSpread, TOTAL, pw),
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
      poseTarget: touchOnly ? 1 : 0,
      pose: touchOnly ? 1 : 0,
      turnPose: touchOnly ? 1 : 0,
      handoff: touchOnly ? 1 : 0,
      onPose: null,
      onSettled: null,
      riffleProgress: 0,
      frontTurn: null,
      backTurn: null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const wasIgniteActive = useRef(false);

  useEffect(() => {
    if (igniteActive === wasIgniteActive.current) return;
    wasIgniteActive.current = igniteActive;
    ignitePointer.inside = false;
    ignitePointer.pressed = false;
    igniteReadyRef.current = false;
    if (igniteActive) {
      motion.poseTarget = 1;
    }
    queueMicrotask(() => {
      if (wasIgniteActive.current !== igniteActive) return;
      setIgniteReady(false);
      setIgniteStarted(false);
      setIgniteComplete(false);
      setIgniteProgress(0);
      if (igniteActive) {
        bumpIgniteRevision();
        setTocOpen(false);
      }
    });
  }, [igniteActive, ignitePointer, motion]);

  /* Drift entry and exit. Entering flattens the book first (the same ready
     latch ignite uses); leaving an active drift glides the leaves home
     through the landing stage instead of cutting to the resting book. */
  const wasDriftRequested = useRef(false);
  useEffect(() => {
    if (driftRequested === wasDriftRequested.current) return;
    wasDriftRequested.current = driftRequested;
    driftPointer.inside = false;
    driftPointer.pressed = false;
    if (driftRequested) motion.poseTarget = 1;
    queueMicrotask(() => {
      if (wasDriftRequested.current !== driftRequested) return;
      if (driftRequested) {
        setDriftFloating(false);
        setTocOpen(false);
        // Re-entry during a landing must let the glide finish; the landed
        // callback re-launches with a fresh field.
        if (driftStageRef.current !== "landing") {
          driftAdvanceRef.current = false;
          bumpDriftRevision();
          setDriftStage("flattening");
        }
      } else {
        setDriftStage((stage) =>
          stage === "adrift"
            ? "landing"
            : stage === "flattening"
              ? "idle"
              : stage,
        );
      }
    });
  }, [driftPointer, driftRequested, motion]);

  /* Watchdog: the stage machine must never hold a floating or flattening
     book whose mode is no longer drift, however the mismatch arose (a raced
     frame, a hot-reload replay). Orphaned leaves glide home; an orphaned
     flatten simply unlocks. */
  useEffect(() => {
    if (driftRequested) return;
    if (driftStage !== "adrift" && driftStage !== "flattening") return;
    queueMicrotask(() => {
      if (driftRequestedRef.current) return;
      if (driftStageRef.current === "adrift") setDriftStage("landing");
      else if (driftStageRef.current === "flattening") setDriftStage("idle");
    });
  }, [driftRequested, driftStage]);

  /* A drift request under reduced motion can never engage (driftRequested
     stays false), so hand the mode straight back — otherwise the dock would
     show Drift selected over a stage that is actually reading. */
  useEffect(() => {
    if (experienceMode === "drift" && prefersReducedMotion) {
      onExperienceModeChange?.("read");
    }
  }, [experienceMode, onExperienceModeChange, prefersReducedMotion]);

  /* The Collect button unmounts with the HUD when the pile lands; if it held
     focus, keyboard flow would drop to <body>. Hand it to the folio. */
  const previousDriftStage = useRef<DriftStage>("idle");
  useEffect(() => {
    const was = previousDriftStage.current;
    previousDriftStage.current = driftStage;
    if (driftStage !== "idle" || was !== "landing") return;
    if (document.activeElement === document.body) {
      stageRef.current
        ?.querySelector<HTMLButtonElement>(".bstage__folio")
        ?.focus();
    }
  }, [driftStage]);

  const onDriftLoosened = useCallback(() => {
    setDriftFloating(true);
  }, []);
  const onDriftLanded = useCallback(() => {
    setDriftFloating(false);
    if (wasDriftRequested.current) {
      // The user re-chose Drift while the pile was still gliding home.
      driftAdvanceRef.current = false;
      bumpDriftRevision();
      setDriftStage("flattening");
    } else {
      setDriftStage("idle");
    }
  }, []);

  const airborne = state.sheet !== null || state.dragging || state.riffle !== null;
  const busy = airborne || textureRefreshPending;
  const currentSpread = state.current;
  const launchingTurn = useRef(false);
  useEffect(() => {
    if (state.sheet !== null || state.riffle !== null) launchingTurn.current = false;
  }, [state.riffle, state.sheet]);
  const launchTurn = useCallback(
    (to: number) => {
      if (modeLocked) return false;
      if (launchingTurn.current || motion.dragging) return false;
      if (!showable(currentSpread, turnFaces(currentSpread, to))) return false;
      launchingTurn.current = true;
      motion.turnPose = motion.pose;
      motion.poseTarget = motion.turnPose;
      motion.turnShift = motion.shift;
      motion.coverVertices = null;
      motion.turnPointerX = motion.pointerX;
      motion.turnPointerY = motion.pointerY;
      motion.turnPointerActive = motion.pointerActive;
      dispatch({ type: "TURN", to });
      return true;
    },
    [currentSpread, modeLocked, motion, showable],
  );
  /** Sends one more leaf after the ones in the air, if its pages are there. */
  const followTurn = useCallback(
    (direction: ArrowDirection) => {
      const landing = landingSpread(state);
      if (!canFollow(state, direction, TOTAL)) return false;
      if (!pageTexturesReady(turnFaces(landing, landing + direction))) return false;
      dispatch({ type: "FOLLOW", direction });
      return true;
    },
    [state],
  );
  const onTexturesReady = useCallback(() => setTexturesReady(true), []);
  const onBookDrawn = useCallback(() => setBookDrawn(true), []);

  // Mirror reducer state into the mutable motion channel.
  useEffect(() => {
    motion.current = state.current;
    motion.leaf = state.sheet;
    if (state.sheet !== null && !state.dragging && state.settleTarget !== null) {
      if (motion.target === null) {
        // Only an explicit pointer-up marks a released drag. Sniffing exact
        // progress values misreads a drag released at an extreme (progress
        // pinned to 0/1) as an auto turn and replays the whole flight.
        motion.released = motion.releasedDrag;
        motion.releasedDrag = false;
        if (!motion.released) {
          // Auto turns (riffle/keyboard) start from the resting side.
          motion.grabY = 0;
          motion.grabOffsetY = 0;
          motion.progress = state.direction === 1 ? 0 : 1;
          motion.velocity = state.direction === 1 ? 1.1 : -1.1;
        }
        motion.turnDirection = state.direction === -1 ? -1 : 1;
        motion.swapReady = false;
      }
      motion.target = state.settleTarget;
      motion.onSettled = () => dispatch({ type: "TICK_COMPLETE" });
    }
    if (state.sheet === null) {
      motion.target = null;
      motion.progress = 0;
      motion.velocity = 0;
      motion.grabOffsetY = 0;
      motion.releasedDrag = false;
      motion.hurried = false;
      motion.sheetEnergy = 0;
      motion.settleHold = 0;
      motion.swapReady = false;
      motion.coverVertices = null;
    } else if (state.riffle !== null) {
      motion.hurried = true;
    }
    motion.poseTarget =
      modeLocked
        ? state.sheet !== null || state.dragging || state.riffle !== null
          ? motion.turnPose
          : 1
        : state.sheet !== null || state.dragging || state.riffle !== null
        ? motion.turnPose
        : touchOnly
          ? 1
          : hoverRef.current || keyedRef.current || !spreadReady(state.current)
            ? 1
            : 0;
  }, [dispatch, modeLocked, motion, pw, spreadReady, state, touchOnly]);

  // The overlay pre-renders the landing spread the moment a turn knows its
  // destination. Its images then fetch and decode — and its entrance motion
  // plays out — during the flight, while the canvas still owns the stage.
  // Without the lookahead, the landed spread mounts fresh `<img>` elements at
  // the very frame the DOM replaces the canvas, and every image flashes
  // paper-white until it arrives.
  const overlaySpread = landingSpread(state);
  const overlaySettledRef = useRef(false);
  const overlaySwapped = useRef(false);
  /* A reader on the keyboard. The page's links live in the overlay, which is
     on stage only while the book lies flat, and a pointer over the book was
     once the only thing that laid it down. The first Tab does the same, until
     a pointer moves. */
  const keyedRef = useRef(false);
  /* The page should take the focus as soon as it is on stage. */
  const pageFocusWanted = useRef(false);
  useLayoutEffect(() => {
    overlaySettledRef.current = false;
    const el = overlayRef.current;
    // The commit that changes overlaySpread also swaps the overlay's children,
    // and it can land between the canvas frames that own this layer's opacity.
    // Hide the layer before this commit paints, or a single frame can show
    // the destination's unloaded DOM through the still-visible overlay. The
    // initial mount keeps its inline opacity: touch devices read the overlay
    // while the canvas is still loading, and there is no swap to hide.
    if (overlaySwapped.current && el) {
      // Hidden, it drops the focus; a turn from the page lands on the page.
      if (document.activeElement === el) pageFocusWanted.current = true;
      el.style.opacity = "0";
      el.style.visibility = "hidden";
      el.style.pointerEvents = "none";
    }
    overlaySwapped.current = true;
    let live = true;
    void settleOverlay(el).then(() => {
      if (live) overlaySettledRef.current = true;
    });
    return () => {
      live = false;
    };
  }, [overlaySpread]);

  // The overlay only appears once the landed mesh reaches its new resting
  // center. During a cover turn, BookScene moves that center with the sheet.
  const atCover = state.current === 0;
  const atBack = state.current === TOTAL - 1;
  const restingShift = bookRestingShift(state.current, TOTAL, pw);
  const pointerFrame = useCallback(
    () =>
      bookPointerFrame({
        viewportCenterX: window.innerWidth / 2,
        viewportCenterY: window.innerHeight / 2,
        shift: motion.shift,
        pageWidth: pw,
        pageHeight: ph,
        visible: atCover ? "right" : atBack ? "left" : "spread",
      }),
    [atBack, atCover, motion, ph, pw],
  );

  const updateIgnitePointer = useCallback(
    (event: globalThis.PointerEvent) => {
      const spineX = window.innerWidth / 2 + motion.shift;
      const left = spineX - pw;
      const top = window.innerHeight / 2 - ph / 2;
      const u = (event.clientX - left) / (pw * 2);
      const v = 1 - (event.clientY - top) / ph;
      const target = event.target instanceof Element ? event.target : null;
      // The keys sheet counts as chrome: a hand reading it is not a hand
      // holding a flame to the paper underneath.
      const overChrome = Boolean(
        target?.closest(".experience-dock, .ignite-hud, .bstage__nav, .keys"),
      );
      const onExistingFace = u < 0.5
        ? currentSpread > 0
        : currentSpread < TOTAL - 1;
      ignitePointer.u = Math.min(1, Math.max(0, u));
      ignitePointer.v = Math.min(1, Math.max(0, v));
      ignitePointer.pointerType = event.pointerType || "mouse";
      ignitePointer.inside =
        igniteActive &&
        igniteReady &&
        !overChrome &&
        onExistingFace &&
        u >= 0 &&
        u <= 1 &&
        v >= 0 &&
        v <= 1;
    },
    [
      currentSpread,
      igniteActive,
      ignitePointer,
      igniteReady,
      motion,
      ph,
      pw,
    ],
  );

  useEffect(() => {
    if (!igniteActive) return;
    const onMove = (event: globalThis.PointerEvent) => {
      updateIgnitePointer(event);
    };
    const onDown = (event: globalThis.PointerEvent) => {
      updateIgnitePointer(event);
      ignitePointer.pressed = event.button === 0 && ignitePointer.inside;
    };
    const release = () => {
      ignitePointer.pressed = false;
    };
    const park = () => {
      ignitePointer.inside = false;
      ignitePointer.pressed = false;
    };
    const onVisibilityChange = () => {
      if (document.hidden) park();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", release, { passive: true });
    window.addEventListener("pointercancel", park, { passive: true });
    window.addEventListener("blur", park);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", park);
      window.removeEventListener("blur", park);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      park();
    };
  }, [igniteActive, ignitePointer, updateIgnitePointer]);

  // The drift pointer channel: viewport-centered CSS px, +y up, shared by
  // reference with the scene like ignite's.
  const updateDriftPointer = useCallback(
    (event: globalThis.PointerEvent) => {
      driftPointer.x = event.clientX - window.innerWidth / 2;
      driftPointer.y = window.innerHeight / 2 - event.clientY;
      driftPointer.pointerType = event.pointerType || "mouse";
      const target = event.target instanceof Element ? event.target : null;
      // The keys sheet counts as chrome: a pointer over the slip is reading,
      // not stirring the leaves beneath it.
      const overChrome = Boolean(
        target?.closest(".experience-dock, .drift-hud, .bstage__nav, .keys"),
      );
      driftPointer.inside = driftStageRef.current === "adrift" && !overChrome;
    },
    [driftPointer],
  );

  useEffect(() => {
    if (driftStage !== "adrift") {
      driftPointer.inside = false;
      driftPointer.pressed = false;
      return;
    }
    const onMove = (event: globalThis.PointerEvent) => {
      updateDriftPointer(event);
    };
    const onDown = (event: globalThis.PointerEvent) => {
      updateDriftPointer(event);
      driftPointer.pressed = event.button === 0 && driftPointer.inside;
    };
    const release = (event: globalThis.PointerEvent) => {
      driftPointer.pressed = false;
      // A lifted finger takes its air current with it; only a mouse cursor
      // keeps blowing from where it rests.
      if (event.pointerType === "touch") driftPointer.inside = false;
    };
    const park = () => {
      driftPointer.inside = false;
      driftPointer.pressed = false;
    };
    const onVisibilityChange = () => {
      if (document.hidden) park();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", release, { passive: true });
    window.addEventListener("pointercancel", park, { passive: true });
    window.addEventListener("blur", park);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", park);
      window.removeEventListener("blur", park);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      park();
    };
  }, [driftPointer, driftStage, updateDriftPointer]);

  // The pages nobody has turned to yet are captured nearest first, and only
  // while the book rests: paper in motion gets the main thread to itself.
  useEffect(() => {
    prefetchAround(state.current);
  }, [state]);
  const resting = bookDrawn && !busy && !modeLocked;
  useEffect(() => {
    allowTextureWarming(resting);
    return () => allowTextureWarming(false);
  }, [resting]);

  // The library's chips and its pause button change the page at rest; the
  // captured textures a future flip will fly must follow, or the turn shows
  // the stale filter or label.
  const seenControls = useRef(libraryControls);
  useEffect(() => {
    if (seenControls.current === libraryControls) return;
    seenControls.current = libraryControls;
    if (librarySpread < 0) return;
    if (wallPaused) {
      // A stopped wall stays where it is, so this one capture can show it
      // there. Releasing it starts nothing while the reader's pause is on.
      holdMosaicDrift();
      releaseMosaicDrift();
    }
    failedRefreshes.current.delete(librarySpread);
    refreshSpread(librarySpread);
  }, [libraryControls, librarySpread, refreshSpread, wallPaused]);

  const interactionRevisions = useMemo(
    () => ({
      features: featuresInteraction.revision,
      resume: resumeInteraction.revision,
    }),
    [featuresInteraction.revision, resumeInteraction.revision],
  );
  const seenInteractionRevisions = useRef(interactionRevisions);
  useEffect(() => {
    for (const spread of ["features", "resume"] as const) {
      if (seenInteractionRevisions.current[spread] === interactionRevisions[spread]) {
        continue;
      }
      seenInteractionRevisions.current = {
        ...seenInteractionRevisions.current,
        [spread]: interactionRevisions[spread],
      };
      const spreadIndex = PERSISTENT_SPREAD_INDEX[spread];
      if (spreadIndex < 0) continue;
      failedRefreshes.current.delete(spreadIndex);
      refreshSpread(spreadIndex);
    }
  }, [interactionRevisions, refreshSpread]);

  // Absolute navigation may arrive while paper is moving. Keep only its latest
  // destination; completed previous/next activations use their own ordered
  // queue so every deliberate rapid tap remains one adjacent turn.
  const prevTarget = useRef(targetSpread);
  const reportedSpread = useRef<number | null>(null);
  const pendingTarget = useRef<number | null>(null);
  /** A new destination for a busy book. Paper in the air lands first; a turn
      or a pull still waiting for its pages is called off. */
  const goWhenFree = useCallback(
    (to: number) => {
      pendingTarget.current = to;
      pendingDrag.current?.cancel();
      if (airborne) {
        motion.hurried = true;
        return;
      }
      tapQueue.current.shift();
      void requestPageTextures([]);
    },
    [airborne, motion],
  );
  useEffect(() => {
    if (!modeLocked) return;
    pendingTarget.current = null;
    tapQueue.current = [];
    heldArrowKeys.current = { left: false, right: false, active: null };
    // Called off, the mode no longer wants its pages: the book is free at once.
    return () => void requestPageTextures([]);
  }, [modeLocked]);
  useEffect(() => {
    if (prevTarget.current === targetSpread) return;
    prevTarget.current = targetSpread;
    if (modeLocked) {
      pendingTarget.current = null;
      return;
    }
    const to = Math.min(Math.max(targetSpread, 0), TOTAL - 1);
    // The parent mirrors a settled spread into the URL. Consume that echo
    // without treating it as a new absolute request if another turn has
    // already started in the meantime.
    if (reportedSpread.current === to) {
      reportedSpread.current = null;
      return;
    }
    reportedSpread.current = null;
    if (busy) {
      goWhenFree(to);
      return;
    }
    pendingTarget.current = null;
    if (to !== currentSpread && !launchTurn(to)) pendingTarget.current = to;
  }, [busy, currentSpread, goWhenFree, modeLocked, launchTurn, targetSpread]);

  useEffect(() => {
    if (modeLocked) return;
    if (busy || pendingTarget.current === null) return;
    const to = pendingTarget.current;
    if (to === currentSpread) pendingTarget.current = null;
    else if (launchTurn(to)) pendingTarget.current = null;
  }, [busy, currentSpread, modeLocked, launchTurn, refreshesLanded]);

  /** How far a hand has moved the paper: 1 is a whole turn forwards. */
  const pull = useCallback(
    (from: number, to: number) => (from - to) / (pw * 2 * 0.82),
    [pw],
  );
  // One drag engine for edge zones (instant) and the page surface (threshold).
  const beginDrag = useCallback(
    (
      edge: "fore" | "back",
      startX: number,
      startY: number,
      pointerId: number,
    ) => {
      if (modeLocked) return;
      if (busy || launchingTurn.current) return;
      if (motion.dragging) return;
      if (motion.leaf !== null && motion.target !== null) return;
      dispatch({ type: "DRAG_START", edge });
      const stage = stageRef.current;
      stage?.classList.add("bstage--dragging");
      try {
        stage?.setPointerCapture(pointerId);
      } catch {
        /* capture is a nicety, not a requirement */
      }
      window.getSelection()?.removeAllRanges();
      const startProgress = edge === "fore" ? 0 : 1;
      motion.progress = startProgress;
      motion.dragTarget = startProgress;
      motion.velocity = 0;
      motion.dragging = true;
      motion.releasedDrag = false;
      motion.swapReady = false;
      motion.grabOffsetY = 0;
      motion.turnPose = motion.pose;
      motion.poseTarget = motion.turnPose;
      motion.turnShift = motion.shift;
      motion.coverVertices = null;
      motion.turnPointerX = motion.pointerX;
      motion.turnPointerY = motion.pointerY;
      motion.turnPointerActive = motion.pointerActive;
      motion.turnDirection = edge === "fore" ? 1 : -1;
      const paperRect = overlayRef.current?.getBoundingClientRect();
      const paperCenterY = paperRect
        ? paperRect.top + paperRect.height / 2
        : window.innerHeight / 2;
      motion.grabY = Math.min(
        1,
        Math.max(-1, (paperCenterY - startY) / (ph / 2)),
      );
      const move = (ev: PointerEvent) => {
        motion.dragTarget = Math.min(
          1,
          Math.max(0, startProgress + pull(startX, ev.clientX)),
        );
        motion.grabOffsetY = Math.min(
          ph * 0.2,
          Math.max(-ph * 0.2, startY - ev.clientY),
        );
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        stage?.classList.remove("bstage--dragging");
        try {
          stage?.releasePointerCapture(pointerId);
        } catch {
          /* released with the pointer */
        }
        motion.dragging = false;
        motion.releasedDrag = true;
        motion.grabOffsetY = 0;
        dispatch({ type: "DRAG_MOVE", progress: motion.progress });
        dispatch({ type: "DRAG_END", velocity: motion.velocity / 3 });
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
    },
    [busy, modeLocked, motion, ph, pull],
  );

  /** The faces a pull from this edge lifts into view. */
  const dragFaces = useCallback(
    (edge: "fore" | "back") =>
      turnFaces(currentSpread, currentSpread + (edge === "fore" ? 1 : -1)),
    [currentSpread],
  );
  /* Paper can only lift once the spread's textures match its live page, and
     once the page behind it has been captured. On a drifted library the press
     holds the wall and recaptures first; either way the drag then begins from
     where it was pressed. A hand that let go by then still gets its turn, if
     that is where the same pull would have left the paper. */
  const startDrag = useCallback(
    (edge: "fore" | "back", x: number, y: number, pointerId: number) => {
      if (showable(currentSpread, dragFaces(edge))) {
        beginDrag(edge, x, y, pointerId);
        return;
      }
      if (textureRefreshesPending.current === 0) return;
      pendingDrag.current?.cancel();
      // Where the hand has been since one flick window ago, oldest first.
      const trail = [{ x, at: performance.now() }];
      const follow = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        const at = performance.now();
        trail.push({ x: ev.clientX, at });
        while (trail.length > 1 && trail[1]!.at <= at - FLICK_WINDOW) trail.shift();
      };
      const release = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        follow(ev);
        cancel();
        const landing = landingOfPull(
          currentSpread,
          edge,
          (edge === "fore" ? 0 : 1) + pull(x, ev.clientX),
          (pull(trail[0]!.x, ev.clientX) * 1000) / FLICK_WINDOW,
        );
        if (landing === currentSpread) return;
        tapQueue.current.push(edge === "fore" ? 1 : -1);
        wakeTapDrain();
      };
      const cancel = () => {
        window.removeEventListener("pointermove", follow);
        window.removeEventListener("pointerup", release);
        window.removeEventListener("pointercancel", cancel);
        if (pendingDrag.current?.pointerId === pointerId) pendingDrag.current = null;
      };
      window.addEventListener("pointermove", follow);
      window.addEventListener("pointerup", release);
      window.addEventListener("pointercancel", cancel);
      pendingDrag.current = { edge, x, y, pointerId, cancel };
    },
    [beginDrag, currentSpread, dragFaces, pull, showable],
  );
  useEffect(() => {
    const drag = pendingDrag.current;
    if (!drag || busy || textureRefreshesPending.current > 0) return;
    drag.cancel();
    // Asked to go somewhere since, the book does that instead.
    if (pendingTarget.current !== null || tapQueue.current.length > 0) return;
    if (!modeLocked && showable(currentSpread, dragFaces(drag.edge))) {
      beginDrag(drag.edge, drag.x, drag.y, drag.pointerId);
    }
  }, [
    beginDrag,
    busy,
    currentSpread,
    dragFaces,
    modeLocked,
    refreshesLanded,
    showable,
  ]);

  const onEdgeDown = useCallback(
    (edge: "fore" | "back") => (e: React.PointerEvent) => {
      e.preventDefault();
      if (modeLocked) return;
      if (busy) return;
      const { clientX, clientY, pointerId } = e;
      startDrag(edge, clientX, clientY, pointerId);
    },
    [busy, modeLocked, startDrag],
  );

  // Grab anywhere on or near the book — posed mesh and live DOM alike: a
  // horizontal pull past a small threshold becomes a page turn; a plain click
  // stays a click. Lives on the stage, not the overlay, so the paper is
  // grabbable even before the WebGL-to-DOM handoff makes the overlay
  // interactive. Never selects text.
  const onSurfaceDown = useCallback(
    (e: React.PointerEvent) => {
      if (modeLocked) return;
      if (!texturesReady) return;
      if (busy) return;
      if (e.button !== 0) return;
      if (motion.leaf !== null || motion.dragging) return;
      // An edge has this press already, and is waiting for its page.
      if (pendingDrag.current?.pointerId === e.pointerId) return;
      if (
        (e.target as HTMLElement | null)?.closest(
          ".bstage__nav, button, a, input, select, textarea, .letter__plate",
        )
      ) {
        return;
      }
      const frame = pointerFrame();
      if (
        !withinBookRegion({
          x: e.clientX,
          y: e.clientY,
          ...frame,
          halfWidth: frame.halfWidth + GRAB_PAD,
          halfHeight: frame.halfHeight + GRAB_PAD,
        })
      ) {
        return;
      }
      const downX = e.clientX;
      const downY = e.clientY;
      const pointerId = e.pointerId;
      let engaged = false;
      const move = (ev: PointerEvent) => {
        if (engaged) return;
        const dx = ev.clientX - downX;
        const dy = ev.clientY - downY;
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          engaged = true;
          cleanup();
          const edge = dx < 0 ? "fore" : "back";
          if (edge === "fore" && state.current >= TOTAL - 1) return;
          if (edge === "back" && state.current <= 0) return;
          // A drag is not a click: swallow the click that would follow. A
          // finger's drag, or one let go outside the window, sends none, so
          // the next press gives the click back to the reader.
          const swallow = (ce: MouseEvent) => {
            ce.stopPropagation();
            ce.preventDefault();
          };
          window.addEventListener("click", swallow, { capture: true, once: true });
          window.addEventListener(
            "pointerdown",
            () => window.removeEventListener("click", swallow, true),
            { capture: true, once: true },
          );
          startDrag(edge, downX, downY, pointerId);
        }
      };
      const cleanup = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", cleanup);
        window.removeEventListener("pointercancel", cleanup);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", cleanup);
      window.addEventListener("pointercancel", cleanup);
    },
    [
      busy,
      modeLocked,
      motion,
      pointerFrame,
      startDrag,
      state,
      texturesReady,
    ],
  );

  // Pose choreography: the book rests as a display object and flattens for
  // reading when the pointer reaches it. One damped channel, no state pops.
  const hoverRef = useRef(false);
  const desiredPose = useCallback(() => {
    if (motion.leaf !== null || motion.dragging || state.riffle !== null) {
      return motion.turnPose;
    }
    if (modeLocked) return 1;
    if (touchOnly) return 1;
    if (hoverRef.current || keyedRef.current) return 1;
    // The pointer has left a drifted library: stay flat, live, until the
    // texture the tilt will show has caught up with the wall.
    if (!spreadReady(currentSpread)) {
      catchUp(currentSpread);
      return 1;
    }
    return 0;
  }, [
    catchUp,
    currentSpread,
    modeLocked,
    motion,
    spreadReady,
    state.riffle,
    touchOnly,
  ]);

  // A recapture that held the pose (above) or a turn (launchTurn) has landed:
  // let the pose go where the pointer now wants it.
  useEffect(() => {
    if (textureRefreshPending) return;
    motion.poseTarget = desiredPose();
  }, [desiredPose, motion, refreshesLanded, textureRefreshPending]);

  const layFlatForKeys = useCallback(() => {
    keyedRef.current = true;
    motion.poseTarget = desiredPose();
  }, [desiredPose, motion]);
  useEffect(() => {
    const onTab = (e: KeyboardEvent) => {
      if (e.key === "Tab") layFlatForKeys();
    };
    window.addEventListener("keydown", onTab);
    return () => window.removeEventListener("keydown", onTab);
  }, [layFlatForKeys]);

  const goToPage = () => {
    pageFocusWanted.current = true;
    layFlatForKeys();
  };

  // Ignite and drift both hand the page to the canvas; their ready latches
  // wait on the same things, so a drifted wall is held and recaptured first,
  // and any page the mode will show that has not been captured yet is.
  const modeFaces = useMemo(
    () => (driftLocked ? ALL_PAGE_KEYS : igniteFaces(currentSpread)),
    [currentSpread, driftLocked],
  );
  useEffect(() => {
    if (modeLocked && !busy) showable(currentSpread, modeFaces);
  }, [busy, currentSpread, modeFaces, modeLocked, refreshesLanded, showable]);

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const frame = pointerFrame();
      const point = {
        x: e.clientX,
        y: e.clientY,
        ...frame,
      };
      const pointer = normalizeBookPointer(point);
      motion.foilPointerX = pointer.x;
      motion.foilPointerY = pointer.y;
      // Pointer capture keeps delivering moves while a page is held. Do not
      // feed that drag path back into the chassis pose: it would rotate the
      // whole magazine on release and create a second apparent recenter. The
      // foil uses its separate live channel above, so its light still follows
      // the hand throughout the turn.
      const poseLocked =
        motion.leaf !== null || motion.dragging || state.riffle !== null;
      if (!poseLocked) {
        motion.pointerX = pointer.x;
        motion.pointerY = pointer.y;
        motion.pointerActive = true;
        keyedRef.current = false;
        hoverRef.current = withinBookRegion({
          ...point,
          halfWidth: frame.halfWidth + GRAB_PAD,
          halfHeight: frame.halfHeight + GRAB_PAD,
        });
        motion.poseTarget = desiredPose();
        // Lying flat, the book holds still behind its live page.
        if (motion.handoff < 0.98 || motion.poseTarget < 1) deferTextureWarming();
      }
    },
    [desiredPose, motion, pointerFrame, state.riffle],
  );

  // The scene reports exact transform alignment every frame. The DOM only
  // replaces the canvas once rotation, scale, and center are all subpixel.
  useEffect(() => {
    const showableMode = () =>
      pageTexturesReady(modeFaces) && Boolean(scene?.lightTablesReady());
    motion.onPose = (_pose: number, handoff: number) => {
      const el = overlayRef.current;
      if (!el) return;
      if (igniteActive && driftStageRef.current === "idle") {
        if (
          !igniteReadyRef.current &&
          !busy &&
          spreadReady(currentSpread) &&
          showableMode() &&
          handoff > 0.985
        ) {
          igniteReadyRef.current = true;
          setIgniteReady(true);
        }
        if (igniteReadyRef.current) {
          el.style.opacity = "0";
          el.style.visibility = "hidden";
          el.style.pointerEvents = "none";
          return;
        }
      }
      // Drift's ready latch: the leaves may only come loose once the book is
      // flat and the WebGL twin matches the DOM it replaces. The request is
      // read through a ref so a frame racing a mode flip can never float a
      // book whose mode already left drift.
      if (
        driftRequestedRef.current &&
        driftStageRef.current === "flattening" &&
        !driftAdvanceRef.current &&
        !busy &&
        spreadReady(currentSpread) &&
        showableMode() &&
        handoff > 0.985
      ) {
        driftAdvanceRef.current = true;
        setDriftStage("adrift");
      }
      if (
        driftStageRef.current === "adrift" ||
        driftStageRef.current === "landing"
      ) {
        // Textures only while any leaf is off the pile; the overlay returns
        // through the normal handoff path after landing.
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        el.style.pointerEvents = "none";
        return;
      }
      // Geometry alone is not enough: until the landed spread's images have
      // decoded and its entrance motion finished, the mesh — whose texture
      // already shows the finished page — keeps the stage.
      const shown = overlaySettledRef.current ? handoff : 0;
      if (shown < 0.02 && document.activeElement === el) pageFocusWanted.current = true;
      el.style.opacity = String(shown);
      el.style.visibility = shown < 0.02 ? "hidden" : "visible";
      el.style.pointerEvents = shown > 0.98 ? "auto" : "none";
      if (shown > 0.98 && pageFocusWanted.current) {
        pageFocusWanted.current = false;
        // Whoever has walked on to another control keeps it.
        const held = document.activeElement;
        if (!held || held === document.body || held === skipRef.current) {
          el.focus({ preventScroll: true });
        }
      }
      // The live library is on stage and staying there: let its wall move on
      // from where the textures hold it. Anything about to hand the page back
      // to the canvas — a pointer leaving, a turn waiting on the recapture, a
      // mode — keeps it held.
      if (
        shown > 0.98 &&
        currentSpread === librarySpread &&
        (touchOnly || hoverRef.current) &&
        textureRefreshesPending.current === 0 &&
        !motion.dragging &&
        motion.leaf === null &&
        pendingDrag.current === null &&
        pendingTarget.current === null &&
        tapQueue.current.length === 0 &&
        !launchingTurn.current &&
        !igniteActive &&
        !driftRequestedRef.current &&
        driftStageRef.current === "idle"
      ) {
        releaseMosaicDrift();
      }
    };
    return () => {
      motion.onPose = null;
    };
  }, [
    busy,
    currentSpread,
    driftRequested,
    igniteActive,
    librarySpread,
    modeFaces,
    motion,
    scene,
    spreadReady,
    touchOnly,
  ]);

  // Deliberate absolute jumps (TOC, Home/End) keep their latest destination.
  const goAbsolute = useCallback(
    (to: number) => {
      if (modeLocked) return;
      if (!texturesReady) return;
      const clamped = Math.min(Math.max(to, 0), TOTAL - 1);
      if (busy) goWhenFree(clamped);
      else {
        pendingTarget.current = null;
        if (clamped !== currentSpread && !launchTurn(clamped)) {
          pendingTarget.current = clamped;
        }
      }
    },
    [busy, currentSpread, goWhenFree, modeLocked, launchTurn, texturesReady],
  );

  // Held arrows advance one page at a time. Button activations use the finite
  // queue below so each deliberate tap survives an in-flight animation.
  const goAdjacent = useCallback(
    (offset: ArrowDirection) => {
      if (
        modeLocked ||
        !texturesReady ||
        busy ||
        launchingTurn.current ||
        pendingTarget.current !== null ||
        tapQueue.current.length > 0
      ) {
        return false;
      }
      const to = Math.min(Math.max(currentSpread + offset, 0), TOTAL - 1);
      if (to === currentSpread) return false;
      if (launchTurn(to)) return true;
      // Deferred behind a library recapture: a quick tap is released long
      // before it lands, so the turn waits in the tap queue instead.
      tapQueue.current.push(offset);
      wakeTapDrain();
      return true;
    },
    [busy, currentSpread, modeLocked, launchTurn, texturesReady],
  );

  const enqueueAdjacent = useCallback(
    (offset: ArrowDirection) => {
      if (modeLocked) return;
      if (!texturesReady) return;
      const to = Math.min(Math.max(currentSpread + offset, 0), TOTAL - 1);
      if (
        !busy &&
        !launchingTurn.current &&
        pendingTarget.current === null &&
        tapQueue.current.length === 0 &&
        to === currentSpread
      ) {
        return;
      }
      tapQueue.current.push(offset);
      wakeTapDrain();
    },
    [busy, currentSpread, modeLocked, texturesReady],
  );

  const onRiffleComplete = useCallback((to?: number) => {
    dispatch({ type: "RIFFLE_COMPLETE", to });
  }, []);

  // Keyboard. Native repeats only tell us that a key is still physically
  // held; page settlement supplies the cadence so repeats cannot skip pages.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!texturesReady) return;
      if (e.defaultPrevented) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target instanceof Element ? e.target : null;
      const editing = t?.closest(
        "input, textarea, select, [contenteditable='true']",
      );
      // The keys sheet answers first. "?" toggles it from anywhere short of
      // an editing context — including from inside the sheet, whose buttons
      // the interactive-target guard below would otherwise swallow — and
      // while it is open the book's own keys stay off the paper: Escape puts
      // the slip away rather than landing the drift, and an arrow must not
      // turn a page behind a sheet that is explaining what the arrow does.
      if (e.key === "?" && !editing) {
        setShortcutsOpen((open) => !open);
        e.preventDefault();
        return;
      }
      if (shortcutsOpen) {
        if (e.key === "Escape") {
          setShortcutsOpen(false);
          e.preventDefault();
        } else if (
          ["ArrowRight", "ArrowLeft", "Home", "End", "g"].includes(e.key)
        ) {
          e.preventDefault();
        }
        return;
      }
      // Escape lands the drift from any focus short of an editing context —
      // the hand that just clicked the dock is exactly the one pressing it,
      // so the interactive-element guard below must not swallow this key.
      // (A landing already in progress just rides.)
      if (e.key === "Escape" && driftRequested && !editing) {
        setTocOpen(false);
        onExperienceModeChange?.("read");
        e.preventDefault();
        return;
      }
      // Escape folds the contents slip from wherever focus sits — usually
      // the folio button that just opened it, or a row of the list — both
      // of which the interactive-target guard below would otherwise keep the
      // key from reaching. A row goes away with the slip, so its focus goes
      // back to the folio rather than to the top of the page.
      if (e.key === "Escape" && tocOpen && !editing) {
        if (tocRef.current?.contains(document.activeElement)) tocToggleRef.current?.focus();
        setTocOpen(false);
        e.preventDefault();
        return;
      }
      if (
        t?.closest(
          "button, a, input, textarea, select, [contenteditable='true'], [role='toolbar']",
        )
      ) {
        return;
      }
      if (modeLocked) {
        if (
          ["ArrowRight", "ArrowLeft", "Home", "End", "g"].includes(e.key)
        ) {
          e.preventDefault();
        }
        return;
      }
      const arrowDirection: ArrowDirection | null =
        e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : null;
      if (arrowDirection !== null) {
        e.preventDefault();
        const key = arrowDirection === 1 ? "right" : "left";
        if (e.repeat || heldArrowKeys.current[key]) return;
        heldArrowKeys.current[key] = true;
        heldArrowKeys.current.active = arrowDirection;
        setHeldDirection(arrowDirection);
        // Pressed while paper is moving, a key still means a page: it waits its
        // turn as a tap does, however soon it is let go.
        if (!goAdjacent(arrowDirection)) enqueueAdjacent(arrowDirection);
        return;
      }
      if ((e.key === "Home" || e.key === "End") && e.repeat) {
        e.preventDefault();
        return;
      }
      if (e.key === "Home") goAbsolute(0);
      else if (e.key === "End") goAbsolute(TOTAL - 1);
      else if (e.key === "g") setShowGrid((v) => !v);
      else return;
      e.preventDefault();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const released: ArrowDirection | null =
        e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : null;
      if (released === null) return;
      const key = released === 1 ? "right" : "left";
      heldArrowKeys.current[key] = false;
      if (heldArrowKeys.current.active !== released) return;
      const fallback =
        released === 1 && heldArrowKeys.current.left
          ? -1
          : released === -1 && heldArrowKeys.current.right
            ? 1
            : null;
      heldArrowKeys.current.active = fallback;
      setHeldDirection(fallback);
    };

    const clearHeldArrows = () => {
      heldArrowKeys.current = { left: false, right: false, active: null };
      setHeldDirection(null);
    };
    const onVisibilityChange = () => {
      if (document.hidden) clearHeldArrows();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", clearHeldArrows);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", clearHeldArrows);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [
    driftRequested,
    enqueueAdjacent,
    goAbsolute,
    goAdjacent,
    modeLocked,
    onExperienceModeChange,
    shortcutsOpen,
    texturesReady,
    tocOpen,
  ]);

  // A press anywhere beside the keys sheet puts it away. The nav's "?"
  // button is exempt: its click already toggles, and closing on its
  // pointerdown first would only reopen the sheet a beat later.
  useEffect(() => {
    if (!shortcutsOpen) return;
    const onPointerDownOutside = (e: PointerEvent) => {
      const target = e.target instanceof Node ? e.target : null;
      if (!target) return;
      if (shortcutSheetRef.current?.contains(target)) return;
      if (shortcutToggleRef.current?.contains(target)) return;
      setShortcutsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDownOutside);
    return () =>
      document.removeEventListener("pointerdown", onPointerDownOutside);
  }, [shortcutsOpen]);

  // Every completed button activation is one relative turn intent, and a leaf
  // of its own. While paper is in the air, one the same way goes up behind it
  // at once; one the other way, or to a page not captured yet, waits for the
  // paper to land, which then hurries. Impossible entries at a physical
  // boundary are discarded without blocking later input.
  useEffect(() => {
    if (modeLocked) return;
    if (launchingTurn.current || pendingTarget.current !== null) return;
    if (airborne) {
      if (state.dragging) return;
      const landing = landingSpread(state);
      while (tapQueue.current.length > 0) {
        const offset = tapQueue.current[0]!;
        const to = landing + offset;
        if (to >= 0 && to < TOTAL) {
          if (followTurn(offset)) tapQueue.current.shift();
          else motion.hurried = true;
          return;
        }
        tapQueue.current.shift();
      }
      return;
    }
    if (busy) return;
    while (tapQueue.current.length > 0) {
      const offset = tapQueue.current[0]!;
      const to = Math.min(Math.max(currentSpread + offset, 0), TOTAL - 1);
      if (to === currentSpread) {
        tapQueue.current.shift();
        continue;
      }
      if (launchTurn(to)) tapQueue.current.shift();
      return;
    }
  }, [
    airborne,
    busy,
    currentSpread,
    followTurn,
    launchTurn,
    modeLocked,
    motion,
    refreshesLanded,
    state,
    tapRevision,
  ]);

  // A held arrow advances once at each resting boundary. Deliberate absolute
  // navigation and finite button taps win first, and the synchronous launch
  // latch prevents the route effect from publishing an intermediate spread.
  useEffect(() => {
    if (modeLocked) return;
    const direction = heldArrowKeys.current.active;
    if (
      busy ||
      direction === null ||
      pendingTarget.current !== null ||
      tapQueue.current.length > 0 ||
      launchingTurn.current
    ) {
      return;
    }
    goAdjacent(direction);
  }, [busy, goAdjacent, heldDirection, modeLocked, refreshesLanded, tapRevision]);

  useEffect(() => {
    if (
      !busy &&
      !launchingTurn.current &&
      pendingTarget.current === null &&
      tapQueue.current.length === 0
    ) {
      reportedSpread.current = state.current;
      onSpreadSettled?.(state.current);
    }
  }, [busy, onSpreadSettled, state]);

  const onIgnition = useCallback(() => {
    setIgniteStarted(true);
  }, []);
  const onIgniteProgress = useCallback((progress: number) => {
    setIgniteProgress(progress);
  }, []);
  const onIgniteComplete = useCallback(() => {
    setIgniteProgress(1);
    setIgniteComplete(true);
  }, []);
  const resetIgnite = useCallback(() => {
    ignitePointer.inside = false;
    ignitePointer.pressed = false;
    setIgniteStarted(false);
    setIgniteComplete(false);
    setIgniteProgress(0);
    bumpIgniteRevision();
  }, [ignitePointer]);

  const pages = spreadPages(state.current);
  const rasterLayout = pageRasterLayout(pw);
  const folioLine = pages
    ? `${String(pages[0]).padStart(2, "0")}-${String(pages[1]).padStart(2, "0")}`
    : state.current === 0
      ? "COVER"
      : "END";

  const shift = restingShift;
  const igniteConsumed = Math.max(1, Math.round(igniteProgress * 100));
  const igniteStatus = !igniteReady
    ? "Flattening the paper…"
    : igniteComplete
      ? "Only ash remains."
      : igniteStarted
        ? igniteProgress < 0.01
          ? "The paper has caught. The flame is spreading."
          : `${igniteConsumed}% consumed`
        : "Move the flame across the paper. Hold to burn deeper.";
  const driftStatus =
    driftStage === "flattening"
      ? "Opening the spread…"
      : driftStage === "landing"
        ? "Re-collating the issue…"
        : driftFloating
          ? "Adrift. Stir the air, drag a leaf, click for a gust. Escape lands the book."
          : "Gravity letting go…";
  const driftLabel =
    driftStage === "flattening"
      ? "Loosening"
      : driftStage === "landing"
        ? "Re-collating"
        : "Adrift";

  return (
    <div
      className={`bstage${igniteActive ? " bstage--ignite" : ""}${igniteReady ? " bstage--ignite-ready" : ""}${driftLocked ? " bstage--drift" : ""}${driftStage === "adrift" || driftStage === "landing" ? " bstage--drift-ready" : ""}`}
      ref={stageRef}
      data-experience={experienceMode}
      // Native image dragging wins before the surface gesture reaches its
      // horizontal threshold. Keep drag ownership with the page-turn engine.
      onDragStart={(event) => event.preventDefault()}
      onPointerDown={onSurfaceDown}
      onPointerMove={onPointerMove}
      aria-busy={!texturesReady || busy}
    >
      <button
        ref={skipRef}
        type="button"
        className="bstage__skip"
        disabled={!texturesReady || modeLocked}
        onClick={goToPage}
      >
        Go to the page
      </button>
      {scene ? (
        <scene.StageCanvas drawn={bookDrawn} onUnavailable={onUnavailable}>
          {texturesReady ? (
            <scene.BookScene
              motion={motion}
              sheet={state.sheet}
              current={state.current}
              riffle={state.riffle}
              pw={pw}
              ph={ph}
              onRiffleComplete={onRiffleComplete}
              onFirstDraw={onBookDrawn}
              ignite={
                igniteActive && igniteReady
                  ? {
                      active: true,
                      revision: igniteRevision,
                      pointer: ignitePointer,
                      reducedMotion: prefersReducedMotion,
                      onIgnition,
                      onProgress: onIgniteProgress,
                      onComplete: onIgniteComplete,
                    }
                  : undefined
              }
              drift={
                driftStage === "adrift" || driftStage === "landing"
                  ? {
                      active: true,
                      revision: driftRevision,
                      pointer: driftPointer,
                      shift: restingShift,
                      landing: driftStage === "landing",
                      onLoosened: onDriftLoosened,
                      onLanded: onDriftLanded,
                    }
                  : undefined
              }
            />
          ) : null}
        </scene.StageCanvas>
      ) : null}

      {driftLocked ? (
        <aside
          className={`drift-hud${driftStage === "adrift" ? " is-adrift" : ""}${driftStage === "landing" ? " is-landing" : ""}`}
        >
          <div className="drift-hud__surface" aria-hidden="true" />
          <p className="visually-hidden" role="status" aria-live="polite">
            {driftStatus}
          </p>
          <span className="drift-hud__label" aria-hidden="true">
            {driftLabel}
          </span>
          {driftStage === "adrift" && onExperienceModeChange ? (
            <button
              type="button"
              className="drift-hud__collect"
              onClick={() => onExperienceModeChange("read")}
            >
              Collect
            </button>
          ) : null}
        </aside>
      ) : null}

      {igniteActive && !driftLocked ? (
        <aside
          className={`ignite-hud${igniteStarted ? " is-burning" : ""}${igniteComplete ? " is-complete" : ""}`}
        >
          <div className="ignite-hud__surface" aria-hidden="true" />
          <p className="visually-hidden" role="status" aria-live="polite">
            {igniteStatus}
          </p>
          <span
            className="ignite-hud__track"
            role="progressbar"
            aria-label="Ignite progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(igniteProgress * 100)}
          >
            <span style={{ transform: `scaleX(${igniteProgress})` }} />
          </span>
          {igniteComplete ? (
            <button type="button" className="ignite-hud__reset" onClick={resetIgnite}>
              Restore
            </button>
          ) : igniteStarted ? (
            <span className="ignite-hud__percent" aria-hidden="true">
              {igniteConsumed}%
            </span>
          ) : null}
        </aside>
      ) : null}

      <div
        ref={overlayRef}
        className="bstage__spread"
        role="group"
        aria-label={pageLabel(overlaySpread)}
        tabIndex={-1}
        style={{
          width: pw * 2,
          height: ph,
          opacity: touchOnly ? 1 : 0,
          transform: `translate(calc(-50% + ${shift}px), -50%)`,
        }}
      >
        <div
          className="bstage__spread-pages"
          style={{
            width: rasterLayout.spreadWidth,
            height: rasterLayout.pageHeight,
            transform: `scale(${rasterLayout.scale})`,
          }}
        >
          <OverlayFace spread={overlaySpread} face="verso" showGrid={showGrid} />
          <OverlayFace spread={overlaySpread} face="recto" showGrid={showGrid} />
        </div>
      </div>

      {/* Fore-edge drag zones sit over everything at the page edges: the one
          place a press grabs the sheet instantly, no pull threshold. */}
      <div
        className="bstage__edge bstage__edge--back"
        style={{ left: `calc(50% + ${shift}px - ${pw}px - ${GRAB_PAD}px)` }}
        onPointerDown={onEdgeDown("back")}
        role="presentation"
      />
      <div
        className="bstage__edge bstage__edge--fore"
        style={{ left: `calc(50% + ${shift}px + ${pw}px - 40px)` }}
        onPointerDown={onEdgeDown("fore")}
        role="presentation"
      />

      <nav className="bstage__nav" aria-label="Pages">
        <button
          className="bstage__arrow mono-label"
          onClick={() => enqueueAdjacent(-1)}
          disabled={!texturesReady || modeLocked}
          aria-disabled={!busy && currentSpread === 0}
          aria-label="Previous spread"
        >
          ←
        </button>
        <button
          ref={tocToggleRef}
          className="bstage__folio mono-label"
          aria-expanded={tocOpen}
          aria-controls={tocOpen ? TOC_ID : undefined}
          aria-label={`Contents, ${folioLine}`}
          disabled={modeLocked}
          onClick={() => setTocOpen((v) => !v)}
        >
          {folioLine}
        </button>
        <button
          className="bstage__arrow mono-label"
          onClick={() => enqueueAdjacent(1)}
          disabled={!texturesReady || modeLocked}
          aria-disabled={!busy && currentSpread === TOTAL - 1}
          aria-label="Next spread"
        >
          →
        </button>
        <button
          ref={shortcutToggleRef}
          className="bstage__help mono-label"
          aria-label="Keyboard shortcuts"
          aria-expanded={shortcutsOpen}
          aria-controls={SHORTCUT_SHEET_ID}
          // The nav folds away with the arrows in ignite and drift, and a
          // button nobody can see must not stay a Tab stop; "?" on the
          // keyboard still opens the sheet in those modes.
          disabled={!texturesReady || modeLocked}
          onClick={() => setShortcutsOpen((v) => !v)}
        >
          ?
        </button>
        {tocOpen ? (
          <ul ref={tocRef} id={TOC_ID} className="bstage__toc" aria-label="Contents">
            {SPREADS.map((def, i) => {
              const p = spreadPages(i);
              return (
                <li key={def.id}>
                  <button
                    className={`bstage__toc-row ${i === state.current ? "bstage__toc-row--here" : ""}`}
                    aria-current={i === state.current ? "page" : undefined}
                    onClick={(event) => {
                      // A key press (detail 0) needs somewhere to stand once
                      // the row is gone. After a click the page keeps the
                      // focus, so the arrow keys turn the book at once.
                      if (event.detail === 0) tocToggleRef.current?.focus();
                      setTocOpen(false);
                      goAbsolute(i);
                    }}
                  >
                    <span className="mono-label bstage__toc-no">
                      {p ? String(p[0]).padStart(2, "0") : i === 0 ? "-" : "··"}
                    </span>
                    <span className="bstage__toc-label">{def.label.toLowerCase()}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </nav>

      {shortcutsOpen ? (
        <ShortcutSheet
          ref={shortcutSheetRef}
          onClose={() => setShortcutsOpen(false)}
        />
      ) : null}

      <div aria-live="polite" className="visually-hidden">
        {`${pageLabel(state.current)} · ${SPREADS[state.current]?.label ?? ""}`}
      </div>

      {!bookDrawn ? <EntryLoader {...textureProgress} /> : null}

      <CaptureFarm
        displayWidth={pw}
        opening={openingFaces}
        onProgress={setTextureProgress}
        onReady={onTexturesReady}
      />
    </div>
  );
}
