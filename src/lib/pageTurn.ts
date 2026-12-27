import type { MouseEvent } from "react";
import { useNavigate } from "react-router";
import { motionOK } from "./motion";
import "@/styles/page-turn.css";

/** "turn": the sheet you were on turns over its left edge, and the next one is
    already lying under it. "lay": the sheet is laid on the desk from below. */
export type PageMove = "turn" | "lay";

/* The browser holds its picture of the old page until this is called. The
   router commits a new page when React gets to it, so only the page itself
   knows when it is there. */
let arrive: (() => void) | null = null;

/** Called by a page of its own once it stands at the place it opens at. */
export function pageArrived() {
  arrive?.();
  arrive = null;
}

/* The motion is of the sheet, not of the desk round it, and only the layout
   knows where the sheet lies. */
function measureSheet(root: HTMLElement) {
  const sheet = document.querySelector("#root > :not(.prerender) .case__sheet")?.getBoundingClientRect();
  const insets = sheet
    ? [sheet.top, root.clientWidth - sheet.right, window.innerHeight - sheet.bottom, sheet.left]
    : [0, 0, 0, 0];
  const [top, right, bottom, left] = insets.map((inset) => `${Math.max(0, inset)}px`);
  root.style.setProperty("--sheet-clip", `inset(${top} ${right} ${bottom} ${left})`);
  root.style.setProperty("--sheet-spine", left!);
}

const isPlainClick = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/* The move under way, and whether its new page is still to come. */
let current: ViewTransition | null = null;
let leaving = false;

function movePage(move: PageMove, go: () => void) {
  const root = document.documentElement;
  root.dataset.pageMove = move;
  if (move === "turn") measureSheet(root);
  leaving = true;
  const transition = document.startViewTransition(async () => {
    await new Promise<void>((resolve) => {
      arrive = resolve;
      go();
    });
    if (move === "lay") measureSheet(root);
    leaving = false;
  });
  current = transition;
  // A move the browser skips still changes the page; there is nothing to say.
  transition.ready.catch(() => {});
  const done = () => {
    // Another move may have begun, and then the page is its business.
    if (current !== transition) return;
    current = null;
    leaving = false;
    delete root.dataset.pageMove;
    root.style.removeProperty("--sheet-clip");
    root.style.removeProperty("--sheet-spine");
  };
  transition.finished.then(done, done);
}

/** The click handler for a link to a page of its own. Where the browser cannot
    move between pages, or the reader asks for less motion, the link is left to
    be a link. */
export function usePageTurn(to: string, move: PageMove) {
  const navigate = useNavigate();
  return (event: MouseEvent) => {
    if (!isPlainClick(event) || !document.startViewTransition || !motionOK()) return;
    event.preventDefault();
    // The second half of a double click asks for the page that is coming.
    if (!leaving) movePage(move, () => void navigate(to));
  };
}
