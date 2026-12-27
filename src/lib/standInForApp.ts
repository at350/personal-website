/* What a visitor gets when the app never comes: the connection dropped its
   script, or the browser is too old to read it. Every page is printed with the
   whole issue inside (scripts/prerender.mjs), hidden only because the app is
   about to replace it, so it takes the app's place instead of a loader that
   never ends.

   src/boot.ts carries this into the page itself. */

import { SPREADS, spreadForRoute } from "@/magazine/folio";

/** Shows the printed issue if the app's own script fails before it has drawn
    anything. Other scripts, such as an extension's or the visit counter, may
    fail as they like. */
export function standInForApp(): void {
  const settle = (event: Event) => {
    const app = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
    if (!app) return;
    // The file never arrived; or it did, and the browser could not run it.
    const failed = event.target === app || (event as ErrorEvent).filename === app.src;
    if (!failed || !document.querySelector("#root > .prerender")) return;
    showPrinted();
  };
  // A file that fails to load tells its own tag and nobody above it, so it is
  // only heard on the way down.
  window.addEventListener("error", settle, true);
}

/** Shows the issue printed inside #root, open at the page the address names. */
export function showPrinted(): void {
  // From here the page is what it is without JavaScript (index.html).
  document.documentElement.classList.remove("js");
  delete document.documentElement.dataset.view;
  document.getElementById("first-page")?.remove();
  // The issue opens at its cover; the address may name a later page.
  const spread = spreadForRoute(window.location.pathname);
  if (spread === 0) return;
  const open = () => document.getElementById(`spread-${SPREADS[spread]?.id}`)?.scrollIntoView();
  open();
  // Safari can still be laying the page out, and loses its place. Once
  // everything is in, go again, unless the reader has moved by then.
  const placed = window.scrollY;
  const again = () => {
    if (window.scrollY === placed || window.scrollY === 0) open();
  };
  if (document.readyState !== "complete") window.addEventListener("load", again, { once: true });
}
