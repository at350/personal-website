import type { MouseEvent } from "react";
import { useNavigate } from "react-router";
import { liftLeaf } from "./leaf";
import { motionOK } from "./motion";
import "@/styles/page-turn.css";

/** "turn": the sheet you were on turns over its left edge, and the next one is
    already lying under it. "lay": the sheet is laid on the desk from below. */
export type PageMove = "turn" | "lay";

/* The router commits a new page when React gets to it, so only the page itself
   knows when it is there. The move waits for it. */
let arrive: (() => void) | null = null;

/** Called by a page of its own once it stands at the place it opens at. */
export function pageArrived() {
  arrive?.();
  arrive = null;
}

/** Whether a move has begun and its new page is still to come. */
let leaving = false;

async function newPage(go: () => void) {
  await new Promise<void>((resolve) => {
    arrive = resolve;
    go();
  });
  leaving = false;
}

const findSheet = () =>
  document.querySelector<HTMLElement>("#root > :not(.prerender) .case__sheet");

async function turnPage(sheet: HTMLElement, go: () => void) {
  const turn = liftLeaf(sheet);
  await newPage(go);
  await turn();
}

/* The browser takes a picture of the page you leave, and the sheet travels over
   it. Only the layout knows where on the desk the sheet lies. */
let current: ViewTransition | null = null;

function layPage(go: () => void) {
  const root = document.documentElement;
  root.dataset.pageMove = "lay";
  const transition = document.startViewTransition(async () => {
    await newPage(go);
    const sheet = findSheet()?.getBoundingClientRect();
    if (!sheet) return;
    const insets = [sheet.top, root.clientWidth - sheet.right, window.innerHeight - sheet.bottom, sheet.left];
    const clip = insets.map((inset) => `${Math.max(0, inset)}px`).join(" ");
    root.style.setProperty("--sheet-clip", `inset(${clip})`);
  });
  current = transition;
  // A move the browser skips still changes the page; there is nothing to say.
  transition.ready.catch(() => {});
  const done = () => {
    // Another move may have begun, and then the page is its business.
    if (current !== transition) return;
    current = null;
    delete root.dataset.pageMove;
    root.style.removeProperty("--sheet-clip");
  };
  transition.finished.then(done, done);
}

const isPlainClick = (event: MouseEvent) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/** The click handler for a link to a page of its own. Where the browser cannot
    move between pages, or the reader asks for less motion, the link is left to
    be a link. */
export function usePageTurn(to: string, move: PageMove) {
  const navigate = useNavigate();
  return (event: MouseEvent) => {
    if (!isPlainClick(event) || !motionOK()) return;
    const sheet = move === "turn" ? findSheet() : null;
    if (move === "turn" ? !sheet?.animate : !document.startViewTransition) return;
    event.preventDefault();
    // The second half of a double click asks for the page that is coming.
    if (leaving) return;
    leaving = true;
    const go = () => void navigate(to);
    if (sheet) void turnPage(sheet, go);
    else layPage(go);
  };
}
