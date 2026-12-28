/* The page a phone reads before the app has loaded.

   scripts/prerender.mjs prints each route's opening page as text ahead of
   #root, exactly as SinglePageView's first commit draws it (same component,
   same props). layOutFirstPage unpacks it during parsing for the visitors the
   boot script put in single-page mode; everyone else's copy stays text and
   fetches nothing. The app then draws the same page underneath, and
   retireFirstPage takes the printed one away. */

import { playCoverEntrance } from "@/lib/coverEntrance";
import { motionOK } from "@/lib/motion";
import { ownMarkup } from "@/lib/ownMarkup";
import { seasonDateline } from "@/lib/season";
import { watchOverflow } from "./overflow";

const ID = "first-page";
const FRONT = '.single__sheet[data-role="under"] > .single__sheet-front';

/** The link or button in the app's copy of a page that `element` is in the
    printed one: the same words and address, and as many before it. */
function counterpart(element: Element, printed: ParentNode): HTMLElement | undefined {
  const alike = (page: ParentNode) =>
    Array.from(page.querySelectorAll<HTMLElement>(element.localName)).filter(
      (other) =>
        other.textContent === element.textContent &&
        other.getAttribute("href") === element.getAttribute("href"),
    );
  const root = document.getElementById("root");
  return root ? alike(root)[alike(printed).indexOf(element as HTMLElement)] : undefined;
}

/** Runs in the page itself, before the app (firstPage.inline.ts), and settles
    what the press could not know about the page it printed: whether this
    visitor turns pages one at a time, the season on the cover, and whether the
    text runs past the paper. The masthead then makes its entrance here, not
    when the app arrives. */
export function layOutFirstPage(): void {
  const printed = document.getElementById(ID);
  if (!(printed instanceof HTMLScriptElement)) return;
  if (document.documentElement.dataset.view !== "single") return;
  // The entry names a page with no URL of its own; this page is not it.
  const entry = history.state?.usr;
  if (entry?.bookSpread != null || entry?.face != null) return;

  const page = document.createElement("div");
  page.id = ID;
  page.innerHTML = ownMarkup("first-page", printed.text);
  const dateline = page.querySelector(".cover2__issue > :last-child");
  if (dateline) dateline.textContent = seasonDateline();
  paintPicturesAtOnce(page, true);
  printed.replaceWith(page);

  const front = page.querySelector<HTMLElement>(FRONT);
  if (front) watchOverflow(front);
  const cover = page.querySelector<HTMLElement>(".cover2");
  if (cover && motionOK()) playCoverEntrance(cover);
}

/** The reader has already been shown the cover, entrance and all, so the live
    one beneath it should simply stand. */
export const coverPrinted = (): boolean =>
  document.querySelector(`#${ID} .cover2`) !== null;

/** Take the printed page away now, whatever it is doing. */
export function dropFirstPage(): void {
  document.getElementById(ID)?.remove();
}

/** The pictures in `page` that the browser already has paint in the same frame
    as the text around them. `decoding="async"` lets a frame go out without
    them, so they would blink each time the page is drawn afresh: when the app
    arrives beneath the printed page, and again when its own copy takes over. */
export function paintPicturesAtOnce(page: ParentNode, all = false): void {
  for (const picture of page.querySelectorAll("img")) {
    if (all || picture.complete) picture.decoding = "sync";
  }
}

/* An article, and the stack on reduced motion, are read in place until the app
   draws the same page over them (index.html). With its content gone for a
   moment, WebKit forgets how far down the reader was, and every browser which
   link had the focus. */
let resume = () => {};

/** Remembers what the reader does with the page inside #root until the app's
    first commit replaces it. Called before the app draws anything. */
export function followReader(): void {
  const printed = document.querySelector("#root > .prerender");
  if (!printed) return;
  let depth = window.scrollY;
  let focused = document.activeElement;
  const watching = new AbortController();
  const watch = (type: string, note: () => void) =>
    window.addEventListener(type, note, { passive: true, signal: watching.signal });
  const noteFocus = () => {
    focused = document.activeElement;
  };
  watch("scroll", () => {
    depth = window.scrollY;
  });
  watch("focusin", noteFocus);
  // Chrome also reports the focus gone when the commit takes the link away.
  // By the end of that task the reader is back where they were.
  watch("focusout", () => queueMicrotask(noteFocus));
  resume = () => {
    resume = () => {};
    watching.abort();
    if (window.scrollY !== depth) window.scrollTo({ top: depth, behavior: "instant" });
    if (focused && printed.contains(focused)) {
      counterpart(focused, printed)?.focus({ preventScroll: true });
    }
  };
}

/** Puts the reader back where they were. Called from the first commit, once
    every page has laid itself out. */
export const resumeReader = (): void => resume();

/** Hand the page over. Called from an effect that runs after every face's own.
    The printed page sits above #root, so if its masthead is still rising it
    stays up, inert, until the last of it (the rule) settles: touches already
    reach the live page underneath, and the change of hands never shows. */
export function retireFirstPage(): void {
  const printed = document.getElementById(ID);
  if (!printed) return;
  const read = printed.querySelector<HTMLElement>(FRONT);
  const live = document.querySelector<HTMLElement>(`#root ${FRONT}`);
  if (!read || !live) return printed.remove();

  /* A long page may already have been scrolled, and its fades are up. The live
     one takes both over as they stand; its own fades would otherwise start
     from nothing at the moment they come into view. */
  const scrolled = read.firstElementChild?.scrollTop ?? 0;
  if (scrolled > 0) live.firstElementChild!.scrollTop = scrolled;
  Object.assign(live.dataset, read.dataset);
  for (const fade of live.querySelectorAll(".single__fade")) {
    fade.getAnimations?.().forEach((transition) => transition.finish());
  }

  const focused = document.activeElement;
  if (focused && printed.contains(focused)) {
    counterpart(focused, printed)?.focus({ preventScroll: true });
  }

  const rising = printed.querySelector(".cover2__rule")?.getAnimations?.()[0];
  if (!rising) return printed.remove();
  printed.inert = true;
  // Where the cover is taller than the paper, a thumb scrolls the live one.
  const follow = () => {
    read.firstElementChild!.scrollTop = live.firstElementChild!.scrollTop;
  };
  live.firstElementChild!.addEventListener("scroll", follow, { passive: true });
  const settled = () => {
    live.firstElementChild?.removeEventListener("scroll", follow);
    printed.remove();
  };
  rising.finished.then(settled, settled);
}
