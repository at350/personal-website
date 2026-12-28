/* The <head> block a prerendered route is stamped with. It replaces the
   marker block in index.html, so the tag set here must stay a superset of the
   dev shell's defaults: the client applier (src/lib/meta.ts) looks these tags
   up by selector and rewrites them in place on navigation. */

import { FEED, type RouteMeta } from "@/lib/route-meta";
import { shareImageFor } from "@/lib/share-image";
import { identityGraph, jsonLd } from "@/lib/structured-data";

/** Attribute-safe text. Titles and deks are editorial copy and may carry
    ampersands, quotes, or angle brackets. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const meta = (attr: "name" | "property", key: string, content: string) =>
  `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`;

export function renderHead(route: RouteMeta): string {
  const image = shareImageFor(route.path);
  return [
    `<title>${escapeHtml(route.title)}</title>`,
    meta("name", "description", route.description),
    `<link rel="canonical" href="${escapeHtml(route.url)}" />`,
    `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(FEED.title)}" href="${escapeHtml(FEED.url)}" />`,
    meta("property", "og:title", route.title),
    meta("property", "og:description", route.description),
    meta("property", "og:url", route.url),
    meta("property", "og:type", route.type),
    meta("property", "og:image", image.url),
    meta("property", "og:image:type", image.type),
    meta("property", "og:image:width", String(image.width)),
    meta("property", "og:image:height", String(image.height)),
    meta("property", "og:image:alt", image.alt),
    meta("name", "twitter:card", "summary_large_image"),
    meta("name", "twitter:title", route.title),
    meta("name", "twitter:description", route.description),
    meta("name", "twitter:image", image.url),
    meta("name", "twitter:image:alt", image.alt),
    /* The site's identity is the same on every page, so the client never
       rewrites it on navigation. */
    `<script type="application/ld+json">${jsonLd(identityGraph())}</script>`,
  ].join("\n    ");
}
