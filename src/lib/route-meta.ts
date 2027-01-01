/* The masthead data for every URL on the site: what goes in the <title>, the
   description, and the share card. One table serves two readers. The
   prerender step stamps it into each route's static <head> at build time, and
   the client (src/lib/meta.ts) re-applies it on every navigation so the head
   a scraper sees and the head a visitor's tab shows never disagree. */

import { SPREADS, spreadForRoute } from "@/magazine/folio";
import { caseStudyFor } from "@/lib/case-studies";
import { dispatches, projects, resume, siteMeta } from "@/lib/content";

/* The production origin. The build passes it in from the environment (the
   deploy workflow sets SITE_URL) and the browser bundle has no `process`,
   so the guard makes the same module safe to ship to visitors, where the
   default is the only address the site has ever been published at. */
export const SITE_URL = (
  (typeof process !== "undefined" && process.env.SITE_URL) ||
  "https://alantai.me"
).replace(/\/$/, "");

export const BASE_TITLE = "Alan Tai";
export const BASE_DESCRIPTION = siteMeta.description;

/** The share plate, one absolute image for every route. It follows SITE_URL
    like the canonical does, so a build for another origin points scrapers at
    its own copy of the plate rather than the production one. */
export const OG_IMAGE = {
  url: `${SITE_URL}/og.png`,
  type: "image/png",
  width: 1200,
  height: 630,
  alt: "Alan Tai, Issue 01",
} as const;

/** The dispatches feed. The feed file and the <link rel="alternate"> every
    page prints read the same URL and title, so a reader pointed at any page
    finds the feed the build actually wrote. */
export const FEED = {
  url: `${SITE_URL}/rss.xml`,
  title: `Site notes by ${BASE_TITLE}`,
} as const;

export interface RouteMeta {
  title: string;
  description: string;
  /** The canonical pathname, without a trailing slash except on the cover. */
  path: string;
  /** SITE_URL + path: what canonical, og:url and the sitemap all print. */
  url: string;
  /** Dispatches and case studies are articles; every spread of the issue is the site itself. */
  type: "website" | "article";
}

const school = resume.education[0];

/* Editorial copy per route. Aliases (like /colophon) get their own line when
   the shared spread's title would mislead; any alias left out here inherits
   its spread's entry below. Each description is what a search result prints
   under the title, so every route gets its own, and each one only restates
   what its page prints.

   A route that shows exactly what another page shows names that page as its
   `canonical`. The URL keeps working and keeps its own title for the tab and
   the share card, but its canonical link, og:url and sitemap entry defer to
   the page it duplicates, so a search engine indexes that page once.
   /colophon opens the contact spread wherever /contact does, and /reader is
   the whole issue again, and /writing opens the contact spread too, whose
   colophon lists the notes. */
const ROUTE_META: Record<string, { title: string; description: string; canonical?: string }> = {
  "/": { title: BASE_TITLE, description: BASE_DESCRIPTION },
  "/contents": {
    title: `Contents, ${BASE_TITLE} Issue 01`,
    description:
      "What's in Issue 01, from the editor's letter to the projects, the resume and the library.",
  },
  "/about": {
    title: `A letter from ${BASE_TITLE}`,
    description:
      "Alan Tai on learning to make things in a student newsroom, and on what reporting and debate have to do with software.",
  },
  "/profile": {
    title: `A profile of ${BASE_TITLE}`,
    description: "How Alan Tai works, plus geocaches, fire hydrants and roadside landmarks.",
  },
  "/projects": {
    title: `Projects by ${BASE_TITLE}`,
    description:
      "Projects by Alan Tai, including a pill tester that won HackMIT and an app used by three golf courses.",
  },
  "/resume": {
    title: `${BASE_TITLE}'s resume`,
    description: `Alan Tai studies ${school.program} at ${school.institution}. Jobs, research and awards, with notes in the margin.`,
  },
  "/library": {
    title: `${BASE_TITLE}'s library`,
    description:
      "The books, films and articles Alan Tai is reading and watching, next to Alan's own posts.",
  },
  "/writing": {
    title: `Site notes by ${BASE_TITLE}`,
    description:
      "Short notes on why this site opens like a book and why the resume has notes in its margins.",
    canonical: "/contact",
  },
  "/contact": {
    title: `Contact ${BASE_TITLE}`,
    description:
      "Get in touch with Alan Tai about internships, research or a project.",
  },
  "/colophon": {
    title: `How ${BASE_TITLE}'s site was made`,
    description:
      "The typefaces, colors and code behind Issue 01 of Alan Tai's site.",
    canonical: "/contact",
  },
  "/reader": {
    title: `${BASE_TITLE}, Issue 01 on one page`,
    description:
      "All of Issue 01 of Alan Tai's site as one long page you can scroll.",
    canonical: "/",
  },
};

const normalizePath = (pathname: string) =>
  pathname !== "/" && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;

export const canonicalUrl = (path: string) => `${SITE_URL}${path}`;

const websiteMeta = (
  path: string,
  { title, description }: { title: string; description: string },
): RouteMeta => ({ title, description, path, url: canonicalUrl(path), type: "website" });

/** Resolve any pathname to its head copy. Unknown paths fall back to the
    cover's, the same way the folio sends an unknown route to spread zero. */
export function metaForPath(pathname: string): RouteMeta {
  const path = normalizePath(pathname);

  const own = ROUTE_META[path];
  if (own) return websiteMeta(own.canonical ?? path, own);

  /* A dispatch lives at exactly /writing/<slug>, the shape the router's
     /writing/:slug matches. Anything deeper under a real slug is a URL nobody
     printed — the app shows Not Found there — so it takes the unknown-path
     road below instead of borrowing the article's title and canonical. */
  const segments = path.split("/");
  if (segments.length === 3 && segments[1] === "writing") {
    const slug = segments[2];
    const dispatch = dispatches.find((d) => d.id === slug);
    if (dispatch) {
      return {
        title: `${dispatch.title}, by ${BASE_TITLE}`,
        description: dispatch.dek,
        path,
        url: canonicalUrl(path),
        type: "article",
      };
    }
  }

  /* A case study lives at /projects/<id>, under the same rule. */
  if (segments.length === 3 && segments[1] === "projects") {
    const study = caseStudyFor(segments[2]);
    const project = projects.find((entry) => entry.id === study?.id);
    if (study && project) {
      return {
        title: `${project.name}, a case study by ${BASE_TITLE}`,
        description: study.description,
        path,
        url: canonicalUrl(path),
        type: "article",
      };
    }
  }

  /* An alias without its own line, or a path nobody printed: borrow the
     spread's copy and point the canonical at the spread's real route, which
     for a path nobody printed is the cover. */
  const spreadRoute = SPREADS[spreadForRoute(path)]?.route ?? "/";
  return websiteMeta(spreadRoute, ROUTE_META[spreadRoute] ?? ROUTE_META["/"]!);
}
