/* The press run. `vite build --ssr` bundles this file for Node, and
   scripts/prerender.mjs calls it once per static route to print the issue as
   real HTML: crawlers, social scrapers and readers without JavaScript get
   the whole magazine, while a visitor with JavaScript never sees it — the
   shell hides `.prerender` the moment the `js` class lands and the app takes
   the root over on its first commit.

   Nothing here may touch window or document during render. Effects do not
   run in renderToString, but render-phase code does, so every spread that
   ends up on the reader stack has to be pure to be printable. */

import { renderToStaticMarkup, renderToString } from "react-dom/server";
import type { ReactNode } from "react";
import { Route, Routes, StaticRouter } from "react-router";
import { ReaderView } from "@/routes/ReaderView";
import { CaseStudyPage } from "@/routes/CaseStudyPage";
import { WritingPage } from "@/routes/WritingPage";
import { SinglePageView } from "@/single/SinglePageView";
import { spreadFaces } from "@/book3d/pageFaces";
import { EntryStage } from "@/components/EntryLoader";
import { items } from "virtual:media-library";
import { SPREADS, isKnownRoute, spreadForRoute } from "@/magazine/folio";
import { caseStudies, caseStudyPath } from "@/lib/case-studies";
import { dispatches, siteMeta } from "@/lib/content";
import { routerBasename, withBasePath } from "@/lib/basePath";
import { FEED, SITE_URL, metaForPath } from "@/lib/route-meta";
import { shareCuts } from "@/lib/share-image";
import { renderHead } from "./head";
import { fontLinks, hoistedPictures, pictureLinks } from "./openingFiles";

/* The feed writer and the share card cutter live outside the bundle and need
   the same dispatch list, site copy, feed address and card list the pages were
   printed from, so they ship out with it. */
export { dispatches, siteMeta, SITE_URL, FEED, shareCuts };

/** Every URL that gets its own static document: each spread's route and its
    aliases, the linear reader, and one page per dispatch and case study. Derived, never
    listed by hand, so a new spread or dispatch is printed on the next build. */
export function staticRoutes(): string[] {
  const spreadRoutes = SPREADS.flatMap((def) =>
    def.route ? [def.route, ...(def.aliases ?? [])] : [],
  );
  return [
    ...spreadRoutes,
    "/reader",
    ...dispatches.map((d) => `/writing/${d.id}`),
    ...caseStudies.map((study) => caseStudyPath(study.id)),
  ];
}

/** The URLs a search engine should index: every static route that is its own
    canonical. /colophon and /reader still print, since a link to either must
    resolve, but they defer to /contact and /, and listing them would only
    hand the engine a duplicate to sort out. */
export function sitemapRoutes(): string[] {
  return staticRoutes().filter((route) => metaForPath(route).path === route);
}

/** The other sites the library shows pictures from, for the content policy. */
export const pictureHosts = [
  ...new Set(
    items.flatMap(({ image }) =>
      image && /^https:/.test(image.src) ? [new URL(image.src).origin] : [],
    ),
  ),
];

/** Where the site is served from; the press checks files against it. */
export const BASE_URL = import.meta.env.BASE_URL;

export interface PrerenderedRoute {
  /** The tags that replace the shell's head marker block. */
  head: string;
  /** The markup that fills #root, wrapped in .prerender. */
  body: string;
  /** The book's entry loader; "" on a page that cannot open the book. */
  gate: string;
  /** The page a phone opens on, text until its script lays it out
      (single/firstPage.ts); "" on a page that has none to print. */
  firstPage: string;
  /** The stack may be read before the app is there, so it needs the visitor's
      clock (stackClock.inline.ts). */
  standsIn: boolean;
}

const isCaseStudyRoute = (pathname: string) => pathname.startsWith("/projects/");
/** The routes that are one standing page and not the issue. */
const isArticleRoute = (pathname: string) =>
  pathname.startsWith("/writing/") || isCaseStudyRoute(pathname);

/** How the wrapper opens in the rendered string; the seam the resource links
    React hoists ahead of the tree are cut at. */
const PRERENDER_OPEN = '<div class="prerender"';

const print = (pathname: string, page: ReactNode) =>
  renderToString(
    <StaticRouter basename={routerBasename()} location={withBasePath(pathname)}>
      {page}
    </StaticRouter>,
  );

/** The markup from `opening` on, without the links React hoists above it. */
const from = (opening: string, html: string) =>
  html.slice(Math.max(html.indexOf(opening), 0));

/** The printed stack is hidden from a visitor with JavaScript, but a browser
    downloads a hidden eager <img> all the same: thirteen plates, 1.6 MB, ahead
    of the app. A lazy one waits for a box it never gets, and with JavaScript
    off browsers ignore the hint, so a reader without it misses nothing.
    The pictures this page fetches for everyone (`links`) must not be lazy: a
    lazy copy makes Safari forget the one it already has, and the app's page
    would open with holes in it until they had loaded a second time. */
const lazily = (html: string, links: string) =>
  html.replace(/<img [^>]*>/g, (tag) => {
    const image = tag.replace(/ loading="[^"]*"/, "");
    const src = /src="([^"]*)"/.exec(image)?.[1];
    return links.includes(`href="${src}"`)
      ? image
      : image.replace("<img", '<img loading="lazy"');
  });

/** The wall deals its plates to the width of the paper, which only the phone
    knows, so the library is the one page of the issue not printed ahead. */
const WALL_ROUTE = SPREADS.find((def) => def.id === "library")!.route;

/** The routes whose printed markup is already the page the app will draw, so
    it can stay up until then: an article for everyone, the stack for a visitor
    on reduced motion who opened it at the top. The rules are in index.html. */
function stillFor(pathname: string): string | undefined {
  if (isArticleRoute(pathname)) return "article";
  if (pathname === "/reader") return "reader";
  return pathname === "/" ? "cover" : undefined;
}

export function render(pathname: string): PrerenderedRoute {
  if (!staticRoutes().includes(pathname)) {
    throw new Error(`"${pathname}" is not a static route and is never prerendered`);
  }

  /* A dispatch or a case study stands alone as its own page — matched through a Route so
     useParams hands it the slug, exactly as the app does. Every other route
     prints the whole issue as the stacked reader: the static document has no
     mode to switch to, so the mast shows no buttons at all. */
  const page = isArticleRoute(pathname) ? (
    <Routes>
      <Route path="/writing/:slug" element={<WritingPage />} />
      <Route path="/projects/:id" element={<CaseStudyPage />} />
    </Routes>
  ) : (
    <ReaderView canOpenBook={false} onOpenBook={() => undefined} />
  );
  const still = stillFor(pathname);
  const stack = print(
    pathname,
    <div className="prerender" data-still={still}>
      {page}
      {still ? <div className="grain" aria-hidden /> : null}
    </div>,
  );

  // The router's own test for "this path opens the issue" (App.tsx).
  const opensIssue = isKnownRoute(pathname);
  const spread = spreadForRoute(pathname);
  const opening = isCaseStudyRoute(pathname)
    ? "case"
    : isArticleRoute(pathname)
      ? "article"
      : spread;
  /* An article's markup is the page everyone reads, so its own eager pictures
     are the ones to fetch: a case study's first, right under its title. */
  const pictures = isArticleRoute(pathname) ? hoistedPictures(stack) : pictureLinks(spread);

  return {
    standsIn: still === "cover" || still === "reader",
    head: [renderHead(metaForPath(pathname)), fontLinks(opening), pictures]
      .filter(Boolean)
      .join("\n    "),
    body: lazily(from(PRERENDER_OPEN, stack), pictures),
    gate: opensIssue
      ? renderToStaticMarkup(<EntryStage pages={spreadFaces(spread).length} />)
      : "",
    firstPage:
      opensIssue && pathname !== WALL_ROUTE
        ? from(
            "<main ",
            print(
              pathname,
              <>
                <SinglePageView targetSpread={spread} still />
                <div className="grain" aria-hidden />
              </>,
            ),
          )
        : "",
  };
}
