/* A page's address, near enough. Phones capitalise what is typed, chat apps
   take the full stop after a link as part of it, and GitHub Pages also answers
   /resume.html and /index.html. Each of these led to the page that says there
   is no page. The address is put right before the app reads it. */

import { isKnownRoute } from "@/magazine/folio";
import { caseStudies, caseStudyPath } from "./case-studies";
import { dispatches } from "./content";
import { routerBasename } from "./basePath";

/** Whether the site has a page at exactly this address. */
const isPage = (path: string): boolean =>
  isKnownRoute(path) ||
  path === "/reader" ||
  dispatches.some(({ id }) => path === `/writing/${id}`) ||
  caseStudies.some(({ id }) => path === caseStudyPath(id));

/** The page `path` was meant to name, or null when it needs no correction or
    names nothing the site has. */
export function pageMeantBy(path: string): string | null {
  if (isPage(path)) return null;
  let typed: string;
  try {
    typed = decodeURIComponent(path);
  } catch {
    return null;
  }
  const meant =
    typed
      .toLowerCase()
      .replace(/\/{2,}/g, "/")
      // What a sentence leaves on the end of a link, and spaces seen or unseen.
      .replace(/[\s\u200b/.,;:!?*_)\]>'"’”»]+$/, "")
      .replace(/\.html$/, "")
      .replace(/^\/index$/, "") || "/";
  return isPage(meant) ? meant : null;
}

/** Puts the address bar right, if it is nearly right. Called before the app
    draws anything, so every part of it reads the same address. */
export function correctAddress(): void {
  const { pathname, search, hash } = window.location;
  const base = routerBasename().replace(/\/$/, "");
  if (!pathname.startsWith(`${base}/`)) return;
  const page = pageMeantBy(pathname.slice(base.length));
  if (page) window.history.replaceState(window.history.state, "", base + page + search + hash);
}
