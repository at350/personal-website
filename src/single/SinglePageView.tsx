/* The issue on a phone: one printed face at a time, turned by thumb.

   The same pure reducer that drives the WebGL book drives this, at total = 20
   faces instead of 11 spreads — `engine.ts` indexes a 1-D sequence with sheets
   between adjacent entries and never assumes two pages per entry. What the
   book answers with Verlet cloth and a texture handoff, this answers with one
   rotated element and a spring, because there is only ever one renderer here.

   Every face mounts once and stays mounted; a turn only changes each sheet's
   role. Faces used to move between three positional slots (under / leaf /
   ready), and React treats a slot change as an unmount, so every turn
   replayed entrance animations and re-decoded images on the pages involved.
   Stable identity is what makes a landed page arrive settled — the same
   contract the book keeps by rasterizing its moving pages.

   What a sheet carries is printed separately. All eighteen faces at once meant
   a phone asked for every image in the issue at once, and the page on screen
   shared the line with the rest. So the first commit prints only the page it
   opens on, and the others follow outward from there (usePrintRun): the next
   few at once, the rest when the reader turns a page. A face is
   printed once, ahead of being seen, and never taken back. */

import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import {
  FACES,
  SPREADS,
  faceForSpread,
  pageLabel,
  spreadForFace,
} from "@/magazine/folio";
import {
  initialEngineState,
  reduce,
  type EngineEvent,
  type EngineState,
} from "@/magazine/engine";
import { PageFace } from "@/magazine/PageFace";
import { usePrefersReducedMotion } from "@/magazine/useViewportMode";
import {
  DRAG_SPAN,
  dragProgress,
  edgeForDelta,
  flickVelocity,
  shouldEngage,
  turnForSwipe,
  type PointerSample,
} from "./dragMath";
import { savesData } from "@/lib/dataSaver";
import { dropFirstPage } from "./firstPage";
import { springAtRest, stepSpring } from "./flipSpring";
import { watchOverflow } from "./overflow";
import "@/styles/single.css";

const TOTAL_FACES = FACES.length;

type SheetRole = "under" | "leaf" | "idle";

interface SinglePageViewProps {
  targetSpread: number;
  /** The page to open in that spread; its first when absent. */
  targetFace?: number;
  onSpreadSettled?: (spread: number) => void;
  onFaceSettled?: (face: number) => void;
  canOpenBook?: boolean;
  onOpenBook?: () => void;
  onOpenReader?: () => void;
  /** Printed at build time (see firstPage.ts): the opening page alone, without
      the nineteen sheets waiting behind it. */
  still?: boolean;
}

/** A page is only measured once there is a page: see `printed` below. */
function useOverflowState(
  frontRef: RefObject<HTMLDivElement | null>,
  printed: boolean,
) {
  useEffect(() => {
    if (printed && frontRef.current) return watchOverflow(frontRef.current);
  }, [frontRef, printed]);
}

/* ---- the print run ------------------------------------------------------ */

/** Before the first turn the press stops this many pages out: enough to turn
    into without a wait, and a visitor who only looks at the page they opened
    does not pay for the pictures of the whole issue. */
const RINGS_AHEAD = 3;
/** How far it ever goes for a reader who saves data: the pages either side. */
const RINGS_SPARING = 1;

/** A stalled image holds the next pages back no longer than this. */
const RING_TIMEOUT_MS = 2500;

function whenIdle(run: () => void): () => void {
  // Safari has no idle callback; a beat after the commit is near enough.
  if (!("requestIdleCallback" in window)) {
    const timer = globalThis.setTimeout(run, 60);
    return () => globalThis.clearTimeout(timer);
  }
  const id = window.requestIdleCallback(run, { timeout: 500 });
  return () => window.cancelIdleCallback(id);
}

/** Calls back once, when every eager image under `root` has landed or failed.
    Lazy ones decide for themselves when to start, so they are not waited for. */
function whenImagesLand(root: HTMLElement | null, done: () => void): () => void {
  const images = [...(root?.querySelectorAll<HTMLImageElement>("img") ?? [])].filter(
    (image) => image.loading !== "lazy" && !image.complete,
  );
  if (images.length === 0) {
    done();
    return () => undefined;
  }
  const waiting = new Set<EventTarget>(images);
  const stop = () => {
    window.clearTimeout(timer);
    for (const image of images) {
      image.removeEventListener("load", landed);
      image.removeEventListener("error", landed);
    }
  };
  const finish = () => {
    stop();
    done();
  };
  const landed = (event: Event) => {
    waiting.delete(event.currentTarget!);
    if (waiting.size === 0) finish();
  };
  const timer = window.setTimeout(finish, RING_TIMEOUT_MS);
  for (const image of images) {
    image.addEventListener("load", landed);
    image.addEventListener("error", landed);
  }
  return stop;
}

/** How far from the page on screen faces are printed: the page itself in the
    first commit, then one more ring of neighbours each time the last ring's
    images have landed and the thread is idle. The next page is therefore
    always the next thing on the wire. Holds still while paper is moving, and
    RINGS_AHEAD out until the reader has turned a page. For a reader who saves
    data it follows a page ahead and no more. */
function usePrintRun(
  paperRef: RefObject<HTMLDivElement | null>,
  busy: boolean,
  reading: boolean,
): number {
  const [reach, setReach] = useState(0);
  useEffect(() => {
    const furthest = savesData() ? RINGS_SPARING : reading ? TOTAL_FACES - 1 : RINGS_AHEAD;
    if (busy || reach >= furthest) return;
    let cancelIdle: (() => void) | null = null;
    const cancelImages = whenImagesLand(paperRef.current, () => {
      cancelIdle = whenIdle(() =>
        startTransition(() => setReach((ring) => ring + 1)),
      );
    });
    return () => {
      cancelImages();
      cancelIdle?.();
    };
  }, [paperRef, busy, reach, reading]);
  return reach;
}

function Sheet({
  index,
  role,
  due,
  opening,
  sheetRef,
}: {
  index: number;
  role: SheetRole;
  /** The page is on screen or close enough to be next. */
  due: boolean;
  /** The page the reader opened on: the only one that runs its entrance. */
  opening: boolean;
  sheetRef: (node: HTMLDivElement | null) => void;
}) {
  const frontRef = useRef<HTMLDivElement>(null);
  /* Latched: a printed face stays printed however far the reader goes. */
  const [printed, setPrinted] = useState(due);
  if (due && !printed) setPrinted(true);
  useOverflowState(frontRef, printed);
  const def = FACES[index]!;

  return (
    <div
      /* --ready is what the cover checks before playing its masthead: a page
         printed on the way to being seen must arrive already settled. */
      className={opening ? "single__sheet" : "single__sheet single__face--ready"}
      data-role={role}
      ref={sheetRef}
      aria-hidden={role !== "under" || undefined}
      inert={role === "idle" || undefined}
    >
      <div className="single__sheet-front" ref={frontRef}>
        {printed ? (
          <PageFace spread={def.spread} side={def.side} mode="single" />
        ) : null}
        <div className="single__shade" data-paper-overlay aria-hidden />
        <div className="single__fade single__fade--top" data-paper-overlay aria-hidden />
        <div
          className="single__fade single__fade--bottom"
          data-paper-overlay
          aria-hidden
        />
      </div>
      <div className="single__sheet-back" aria-hidden />
    </div>
  );
}

export function SinglePageView({
  targetSpread,
  targetFace = faceForSpread(targetSpread),
  onSpreadSettled,
  onFaceSettled,
  canOpenBook = false,
  onOpenBook,
  onOpenReader,
  still = false,
}: SinglePageViewProps) {
  const [state, dispatch] = useReducer(
    (s: EngineState, e: EngineEvent) => reduce(s, e, TOTAL_FACES),
    targetFace,
    initialEngineState,
  );
  const { current, sheet, riffle, settleTarget, dragging, progress } = state;
  const [openingFace] = useState(current);
  const reducedMotion = usePrefersReducedMotion();
  const [contentsOpen, setContentsOpen] = useState(false);

  const paperRef = useRef<HTMLDivElement>(null);
  /* One element per face, stable for the life of the view. */
  const sheetRefs = useRef<(HTMLDivElement | null)[]>([]);
  /* The sheet element the current turn rotates. */
  const paintTargetRef = useRef<HTMLDivElement | null>(null);
  /* Progress is written straight to the element during a drag and a settle.
     Routing it through React would re-render eighteen live faces per frame. */
  const progressRef = useRef(0);
  /* Progress-units per second, converted from the pointer's px/ms at release
     so the settle continues the throw rather than restarting from rest. */
  const flungVelocityRef = useRef(0);

  const paint = useCallback((value: number) => {
    progressRef.current = value;
    paintTargetRef.current?.style.setProperty("--flip", String(value));
  }, []);

  const face = FACES[current];
  const underFace = sheet === null ? current : sheet + 1;
  const busy = sheet !== null || riffle !== null;
  /* Latched, so that turning back to the first page does not stop the press. */
  const [reading, setReading] = useState(false);
  if (current !== openingFace && !reading) setReading(true);
  const reach = usePrintRun(paperRef, busy, reading);

  /* Aim the paint at the turning sheet before the browser shows the commit —
     a backward turn's leaf must already lie flipped (--flip: 1) on its first
     visible frame, or the previous page flashes flat over the current one.
     At rest, clear every inline --flip so each sheet lies flat for its next
     role. */
  useLayoutEffect(() => {
    if (sheet === null) {
      paintTargetRef.current = null;
      progressRef.current = 0;
      for (const node of sheetRefs.current) node?.style.removeProperty("--flip");
      return;
    }
    paintTargetRef.current = sheetRefs.current[sheet] ?? null;
    paint(progress);
  }, [sheet, progress, paint]);

  /* The printed first page may still be finishing its entrance over this one.
     Anything the reader sets in motion happens on the live page, in view. */
  useLayoutEffect(() => {
    if (busy || contentsOpen) dropFirstPage();
  }, [busy, contentsOpen]);

  /* ---- settle -------------------------------------------------------- */

  const settling = sheet !== null && !dragging && settleTarget !== null;

  useEffect(() => {
    if (!settling || settleTarget === null) return;
    if (reducedMotion) {
      paint(settleTarget);
      dispatch({ type: "TICK_COMPLETE" });
      return;
    }

    let frame = 0;
    let last = performance.now();
    let spring = {
      value: progressRef.current,
      velocity: flungVelocityRef.current,
    };
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      spring = stepSpring(spring, settleTarget, dt);
      if (springAtRest(spring, settleTarget)) {
        paint(settleTarget);
        dispatch({ type: "TICK_COMPLETE" });
        return;
      }
      paint(spring.value);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [settling, settleTarget, reducedMotion, paint]);

  /* A riffle (a jump of more than one face, from the contents or a deep link)
     lands after a beat rather than flicking eighteen leaves past the reader. */
  useEffect(() => {
    if (riffle === null) return;
    const timer = window.setTimeout(
      () => dispatch({ type: "RIFFLE_COMPLETE" }),
      reducedMotion ? 0 : 260,
    );
    return () => window.clearTimeout(timer);
  }, [riffle, reducedMotion]);

  /* iOS rubber-bands the document under a position:fixed stage unless the
     root itself cannot scroll. */
  useEffect(() => {
    document.documentElement.classList.add("fn-lock-scroll");
    return () => document.documentElement.classList.remove("fn-lock-scroll");
  }, []);

  /* ---- navigation ---------------------------------------------------- */

  const turnTo = useCallback((to: number) => {
    dispatch({ type: "TURN", to });
  }, []);

  /* The engine turns one page at a time and lets a TURN that comes in between
     go by. Two quick taps mean two pages, so the ones made while the paper is
     moving are kept and turned together when it lands. */
  const owedRef = useRef(0);
  const step = useCallback(
    (way: 1 | -1) => {
      if (busy) owedRef.current += way;
      else turnTo(current + way);
    },
    [busy, current, turnTo],
  );
  useEffect(() => {
    if (busy || owedRef.current === 0) return;
    const owed = owedRef.current;
    owedRef.current = 0;
    turnTo(current + owed);
  }, [busy, current, turnTo]);

  /* A swipe can end after the paper it began over has landed, so it asks for
     the step as it is by then. */
  const latestStep = useRef(step);
  useEffect(() => {
    latestStep.current = step;
  }, [step]);

  /* ---- gesture ------------------------------------------------------- */

  const gesture = useRef<{
    id: number;
    startX: number;
    startY: number;
    engaged: boolean;
    /** It began while a page was still turning, so it moves no paper. */
    late: boolean;
    startProgress: 0 | 1;
    samples: PointerSample[];
  } | null>(null);
  const swallowClick = useRef(false);
  const detachGesture = useRef<(() => void) | null>(null);

  const stopListening = useCallback(() => {
    detachGesture.current?.();
    detachGesture.current = null;
  }, []);

  useEffect(() => () => stopListening(), [stopListening]);

  const endGesture = useCallback((event: { pointerId: number }) => {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    gesture.current = null;
    stopListening();
    if (!drag.engaged) return;
    try {
      paperRef.current?.releasePointerCapture?.(event.pointerId);
    } catch {
      /* capture is a nicety; iOS Safari often never granted it */
    }
    const velocity = flickVelocity(drag.samples);
    const span = Math.max(1, (paperRef.current?.clientWidth ?? 1) * DRAG_SPAN);
    if (drag.late) {
      const travel = (drag.startX - drag.samples.at(-1)!.x) / span;
      const way = turnForSwipe(travel, velocity);
      if (way !== 0) latestStep.current(way);
      return;
    }
    // px/ms → progress/s: over the span that is a whole turn, times 1000.
    flungVelocityRef.current = (velocity / span) * 1000;
    dispatch({ type: "DRAG_MOVE", progress: progressRef.current });
    dispatch({ type: "DRAG_END", velocity });
  }, [stopListening]);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent) => {
      // A second finger does not take the paper from the first.
      if (event.button !== 0 || gesture.current?.engaged) return;
      /* A swipe sends no click on a touch screen. Its guard must not stay up
         and take the reader's next tap. */
      swallowClick.current = false;
      stopListening();
      gesture.current = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        engaged: false,
        late: busy,
        startProgress: 0,
        samples: [{ x: event.clientX, t: event.timeStamp }],
      };

      const onMove = (move: PointerEvent) => {
        const drag = gesture.current;
        if (!drag || drag.id !== move.pointerId) return;
        drag.samples.push({ x: move.clientX, t: move.timeStamp });
        if (drag.samples.length > 8) drag.samples.shift();

        if (!drag.engaged) {
          const dx = move.clientX - drag.startX;
          const dy = move.clientY - drag.startY;
          if (!shouldEngage(dx, dy)) return;
          const edge = edgeForDelta(dx);
          // A back-edge pull starts from a sheet already lying flipped left.
          drag.startProgress = edge === "fore" ? 0 : 1;
          drag.startX = move.clientX;
          drag.engaged = true;
          swallowClick.current = true;
          if (drag.late) return;
          try {
            paperRef.current?.setPointerCapture(move.pointerId);
          } catch {
            /* window listeners keep the gesture without capture */
          }
          /* Every sheet is always mounted, so an unguarded paint would rotate
             real paper even when the engine refuses the turn at either cover.
             Only aim at a sheet the engine will actually fly. */
          const canTurn =
            edge === "fore" ? current < TOTAL_FACES - 1 : current > 0;
          paintTargetRef.current = canTurn
            ? (sheetRefs.current[edge === "fore" ? current : current - 1] ?? null)
            : null;
          dispatch({ type: "DRAG_START", edge });
          paint(drag.startProgress);
          return;
        }

        if (drag.late) return;
        const width = paperRef.current?.clientWidth ?? 1;
        paint(dragProgress(drag.startProgress, drag.startX, move.clientX, width));
      };

      const onUp = (up: PointerEvent) => endGesture(up);
      const onTouchMove = (touch: TouchEvent) => {
        if (gesture.current?.engaged) touch.preventDefault();
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      window.addEventListener("touchmove", onTouchMove, { passive: false });
      detachGesture.current = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        window.removeEventListener("touchmove", onTouchMove);
      };
    },
    [busy, current, paint, endGesture, stopListening],
  );

  /* A drag that began on a link must not also follow it. */
  const onClickCapture = useCallback((event: ReactMouseEvent) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  const onDragStart = useCallback((event: ReactDragEvent) => {
    event.preventDefault();
  }, []);

  /* An address bar change turns the page. Only an actual *change* of target
     counts: reacting to any disagreement instead would fight the reader, since
     the page lands before the parent echoes the new route back, and the stale
     target would immediately turn it home again. Two faces also share one
     route, so turning from a verso to its own recto must not yank back. */
  const appliedTarget = useRef(targetSpread);
  useEffect(() => {
    if (appliedTarget.current === targetSpread) return;
    appliedTarget.current = targetSpread;
    if (spreadForFace(current) === targetSpread) return;
    turnTo(targetFace);
  }, [targetSpread, targetFace, current, turnTo]);

  const settledSpread = busy ? null : spreadForFace(current);
  useEffect(() => {
    if (settledSpread !== null) onSpreadSettled?.(settledSpread);
  }, [settledSpread, onSpreadSettled]);
  useEffect(() => {
    if (!busy) onFaceSettled?.(current);
  }, [busy, current, onFaceSettled]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "Escape" && contentsOpen) {
        setContentsOpen(false);
        return;
      }
      // A key event can be dispatched at the window itself, which is not an
      // Element and has no closest().
      const target = event.target instanceof Element ? event.target : null;
      if (
        target?.closest(
          "button, a, input, textarea, select, [contenteditable='true']",
        )
      ) {
        return;
      }
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        // A key held down turns a page at a time and stops when it is let go.
        if (!event.repeat || !busy) step(event.key === "ArrowRight" ? 1 : -1);
      }
      else if (event.key === "Home") turnTo(0);
      else if (event.key === "End") turnTo(TOTAL_FACES - 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, step, turnTo, contentsOpen]);

  /* ---- render -------------------------------------------------------- */

  const announcement = useMemo(() => {
    const spread = spreadForFace(current);
    return `${pageLabel(spread)} · ${SPREADS[spread]?.label ?? ""}`;
  }, [current]);

  return (
    <main className="single" data-busy={busy || undefined}>
      <header className="single__chrome single__chrome--top">
        <p className="mono-label single__mast">ALAN TAI / ISSUE 01</p>
        <button
          type="button"
          className="mono-label single__toc-open"
          aria-expanded={contentsOpen}
          onClick={() => setContentsOpen((open) => !open)}
        >
          contents
        </button>
      </header>

      <div
        className="single__paper"
        ref={paperRef}
        onPointerDown={onPointerDown}
        onDragStart={onDragStart}
        onClickCapture={onClickCapture}
      >
        {FACES.map((def, index) => {
          const role: SheetRole =
            sheet !== null && index === sheet
              ? "leaf"
              : index === underFace
                ? "under"
                : "idle";
          if (still && role === "idle") return null;
          return (
            <Sheet
              key={`${def.spread}:${def.side}`}
              index={index}
              role={role}
              due={
                role !== "idle" ||
                index === riffle?.to ||
                Math.abs(index - current) <= reach
              }
              opening={index === openingFace}
              sheetRef={(node) => {
                sheetRefs.current[index] = node;
              }}
            />
          );
        })}
      </div>

      <nav className="single__chrome single__chrome--bottom" aria-label="Pages">
        <button
          type="button"
          className="single__step"
          aria-label="Previous page"
          disabled={current === 0}
          onClick={() => step(-1)}
        >
          ←
        </button>
        <p className="mono-label single__folio" aria-hidden>
          {face?.page === null || face?.page === undefined
            ? SPREADS[spreadForFace(current)]?.kind === "back"
              ? "END"
              : "COVER"
            : String(face.page).padStart(2, "0")}
        </p>
        <button
          type="button"
          className="single__step"
          aria-label="Next page"
          disabled={current === TOTAL_FACES - 1}
          onClick={() => step(1)}
        >
          →
        </button>
      </nav>

      {contentsOpen ? (
        <div className="single__toc">
          <ul>
            {SPREADS.map((def, spread) => (
              <li key={def.id}>
                <button
                  type="button"
                  className="mono-label"
                  onClick={() => {
                    turnTo(faceForSpread(spread));
                    setContentsOpen(false);
                  }}
                >
                  <span>{def.label}</span>
                  <span aria-hidden>{pageLabel(spread)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="single__toc-modes">
            {canOpenBook ? (
              <button type="button" className="mono-label" onClick={onOpenBook}>
                open as book
              </button>
            ) : null}
            <button type="button" className="mono-label" onClick={onOpenReader}>
              read as one page
            </button>
          </div>
        </div>
      ) : null}

      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
    </main>
  );
}
