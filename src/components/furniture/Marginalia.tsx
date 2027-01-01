import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { PersistentInteractionSpread } from "@/magazine/persistent-interactions";
import {
  setPersistentInteractionOpenKey,
  usePersistentInteraction,
} from "@/magazine/persistent-interactions";
import "@/styles/furniture.css";

interface MarginaliaProps {
  label: string;
  ariaLabel: string;
  /** Footnote numeral shown as the mark, e.g. 3 renders "03". */
  index: number;
  /** Stable content key shared by the visible page and capture-farm copy. */
  stateKey: string;
  stateSpread: PersistentInteractionSpread;
  children: React.ReactNode;
}

/**
 * A vermilion ✳ in the margin. Opens on hover (with an appear delay),
 * and stickily on click or keyboard focus. Esc or a second press dismisses.
 */
export function Marginalia({
  label,
  ariaLabel,
  index,
  stateKey,
  stateSpread,
  children,
}: MarginaliaProps) {
  const { openKey } = usePersistentInteraction(stateSpread);
  const pinned = openKey === stateKey;
  const id = useId();
  const rootRef = useRef<HTMLSpanElement>(null);
  /* The pointer or the focus is on the mark, which shows the note by itself. */
  const [near, setNear] = useState(false);
  /* Put away by the reader. The press that does it leaves the pointer and the
     focus where they were, so without this they would keep the note open. It
     holds until either one comes to the mark again. */
  const [dismissed, setDismissed] = useState(false);

  const setPinned = useCallback(
    (next: boolean) => {
      setPersistentInteractionOpenKey(stateSpread, next ? stateKey : null);
    },
    [stateKey, stateSpread],
  );
  const approach = () => {
    setNear(true);
    setDismissed(false);
  };
  const leave = () => setNear(false);

  useEffect(() => {
    if (!pinned && !near) return;
    // Capture-farm copies mirror state for rasterization but must not compete
    // with the visible control for global dismiss events.
    if (rootRef.current?.closest("[data-capture-farm]")) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPinned(false);
      setDismissed(true);
    };
    const onClickAway = (e: PointerEvent) => {
      if (
        e.target instanceof Element &&
        e.target.closest(".marginalia__mark")
      ) {
        return;
      }
      if (!rootRef.current?.contains(e.target as Node)) setPinned(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onClickAway);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onClickAway);
    };
  }, [near, pinned, setPinned]);

  /* The accessible name starts with the number on the page, so someone who
     drives the page by voice can say what they see. */
  const mark = String(index).padStart(2, "0");

  return (
    <span
      className="marginalia"
      data-open={pinned || undefined}
      data-dismissed={(dismissed && !pinned) || undefined}
      ref={rootRef}
      onPointerEnter={approach}
      onPointerLeave={leave}
      onFocus={approach}
      onBlur={leave}
    >
      <button
        type="button"
        className="marginalia__mark"
        aria-expanded={pinned}
        aria-controls={id}
        aria-label={`${mark}. ${ariaLabel}`}
        onClick={() => {
          setPinned(!pinned);
          setDismissed(pinned);
        }}
      >
        {mark}
      </button>
      <span className="marginalia__note" role="note" id={id}>
        <span className="marginalia__label mono-label">{label}</span>
        <span className="marginalia__text">{children}</span>
      </span>
    </span>
  );
}
