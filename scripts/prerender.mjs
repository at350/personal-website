/* The bindery. Runs after both Vite builds: takes dist/index.html as the
   shell, asks the SSR bundle in dist-ssr/ to print every static route, and
   writes one finished document per URL into dist/ — plus the feed, the
   sitemap, robots.txt, and the two files GitHub Pages needs to serve a
   single-page app honestly.

   The splicing helpers and the writers for those three files are exported
   and pure so tests/prerender.test.tsx can press a page without a build; the
   run itself only starts when this file is the script Node was handed. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { withPolicy } from "./content-policy.mjs";
import { inlineScript } from "./inline-script.mjs";

const HEAD_START = "<!--head:start-->";
const HEAD_END = "<!--head:end-->";
const ROOT = '<div id="root"></div>';
const BOOT = /<!--boot:start-->[\s\S]*?<!--boot:end-->/;
/** All a page needs from the boot script when it cannot open the book. */
const JS_CLASS = '<script>document.documentElement.classList.add("js")</script>';

/** The seams the shell must keep for a page to be pressed into it. */
export const MARKERS = [HEAD_START, HEAD_END, ROOT];

/** Where a route's finished document lands under dist/. Every route but the
    cover is a flat file — dist/about.html, dist/writing/why-a-magazine.html —
    never dist/about/index.html alone. GitHub Pages answers an extensionless URL
    from the matching .html as is, while a directory earns a 301 onto its
    trailing slash, and that redirect would contradict the slash-less
    canonical, og:url, sitemap and feed links every page prints. A file
    writing.html and a directory writing/ sit side by side without fuss. */
export function fileForRoute(dist, route) {
  return route === "/"
    ? resolve(dist, "index.html")
    : resolve(dist, `${route.slice(1)}.html`);
}

/** The second copy of a route's document, for the same address with a slash
    on the end: dist/about/index.html answers /about/, which Pages would
    otherwise serve as a 404. The flat file still answers /about without a
    redirect, because Pages prefers it to a directory of the same name, and
    both copies name the slash-less address as canonical. The cover has none:
    its address is the slash. */
export function slashFileForRoute(dist, route) {
  return route === "/" ? null : resolve(dist, route.slice(1), "index.html");
}

/** The shell with one route pressed into it: its head, the book's loader and
    the phone's opening page (`gate` and `firstPage`, empty where a route has
    none), the stack, and the scripts two of those need. Every splice is cut
    by index rather than String.replace: a replacement string there reads "$&",
    "$'", "$`" and "$$" as patterns, and a page's copy is free to say any of
    them; a "$&" in a dek would print the root marker twice. */
export function documentFor(
  shell,
  { head, body, gate = "", firstPage = "", standsIn = false },
  { layOut = "", stackClock = "" } = {},
) {
  for (const marker of MARKERS) {
    if (!shell.includes(marker)) {
      throw new Error(`the shell lost its "${marker}" marker`);
    }
  }
  const headStart = shell.indexOf(HEAD_START);
  const headEnd = shell.indexOf(HEAD_END) + HEAD_END.length;
  const rootStart = shell.indexOf(ROOT);
  if (headEnd > rootStart) {
    throw new Error("the shell's head markers must come before #root");
  }
  // The boot script picks between the views of the issue; a page that is not
  // the issue has only one, and carries neither the script nor the loader.
  const rest = shell.slice(headEnd, rootStart);
  return (
    shell.slice(0, headStart) +
    `${HEAD_START}\n    ${head}\n    ${HEAD_END}` +
    (gate ? rest : withoutBoot(rest)) +
    (firstPage && `${asText(firstPage)}<script>${layOut}</script>`) +
    `<div id="root">${gate && `<div class="entry-press">${gate}</div>`}${body}` +
    (standsIn ? `<script>${stackClock}</script></div>` : "</div>") +
    shell.slice(rootStart + ROOT.length)
  );
}

/** The phone's opening page, as text until its script unpacks it
    (src/single/firstPage.ts). Browsers would leave a <template> alone too, but
    the parsers many scrapers use take one for part of the page, and would find
    the cover twice, this copy first. */
function asText(firstPage) {
  if (/<\/?script/i.test(firstPage)) {
    throw new Error("the first page holds a script, which cannot travel inside another");
  }
  return `<script type="text/plain" id="first-page">${firstPage}</script>`;
}

export const withoutBoot = (html) => html.replace(BOOT, () => JS_CLASS);

/** Every file the boot script names. */
export const bootFiles = (html) =>
  [...(BOOT.exec(html)?.[0] ?? "").matchAll(/\[[`"]([^`"]+)[`"],[`"](?:script|style|font)[`"]/g)].map(
    (match) => match[1],
  );

/** Every file a pressed page's own head asks for ahead of time. */
export const preloadedFiles = (html) =>
  [...html.matchAll(/<link rel="preload"[^>]* href="([^"]+)"/g)].map((match) => match[1]);

const escape = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** An ISO calendar day as the RFC 822 date-time RSS readers parse. A
    dispatch records the day it went out, not the hour, so it is stamped at
    midnight UTC. */
export function rfc822Day(isoDay) {
  return new Date(`${isoDay}T00:00:00Z`).toUTCString();
}

/** A dispatch as the HTML a feed reader shows: the dek, then the body, as on
    its own page. The copy is escaped as text, so it can never hold the "]]>"
    that would close the CDATA section around it early. */
function articleFor({ dek, body }) {
  return [`<p><em>${escape(dek)}</em></p>`, ...body.map((text) => `<p>${escape(text)}</p>`)].join("\n");
}

/** The dispatches feed. The self link and the language are what feed
    validators ask for, and each item's pubDate lets a reader order it. The
    description is the summary a list shows; content:encoded carries the whole
    dispatch, so it can be read in the feed reader. */
export function feedFor(site, feed, dispatches) {
  const items = dispatches
    .map(
      (d) => `    <item>
      <title>${escape(d.title)}</title>
      <link>${site}/writing/${d.id}</link>
      <guid>${site}/writing/${d.id}</guid>
      <pubDate>${rfc822Day(d.published)}</pubDate>
      <description>${escape(d.dek)}</description>
      <content:encoded><![CDATA[${articleFor(d)}]]></content:encoded>
    </item>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>${escape(feed.title)}</title>
    <link>${site}</link>
    <description>${escape(feed.title)}. Occasional writing.</description>
    <language>en</language>
    <atom:link href="${feed.url}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;
}

/** The sitemap: exactly the routes it is handed, which the press run
    limits to the ones that are their own canonical. */
export function sitemapFor(site, routes) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes.map((r) => `  <url><loc>${site}${r}</loc></url>`).join("\n")}
</urlset>
`;
}

/** Every crawler is welcome everywhere; the file exists to say where the
    sitemap is. Crawlers read it only at a host's root, so a build for a
    project subpath prints one nothing reads, which is harmless. */
export function robotsFor(site) {
  return `User-agent: *
Allow: /

Sitemap: ${site}/sitemap.xml
`;
}

/** One share card: the picture cut to the card's shape from its top edge,
    where these pictures keep their names and their subjects. */
export const cutShareImage = (source, { width, height }) =>
  sharp(source).resize(width, height, { fit: "cover", position: "top" }).jpeg({ quality: 82, mozjpeg: true });

async function main() {
  const root = process.cwd();
  const dist = resolve(root, "dist");
  const bundle = resolve(root, "dist-ssr/entry.js");

  /* A missing or broken bundle must stop the build, not ship a site whose
     every page is an empty shell with the cover's head on it. */
  if (!existsSync(bundle)) {
    console.error(
      `prerender: no SSR bundle at ${bundle}. Run "vite build --ssr src/prerender/entry.tsx --outDir dist-ssr" first.`,
    );
    process.exit(1);
  }
  let press;
  try {
    press = await import(pathToFileURL(bundle).href);
  } catch (error) {
    console.error("prerender: the SSR bundle failed to load.");
    console.error(error);
    process.exit(1);
  }
  const { render, staticRoutes, sitemapRoutes, pictureHosts, dispatches, shareCuts, FEED, SITE_URL: SITE } = press;

  const shellPath = resolve(dist, "index.html");
  if (!existsSync(shellPath)) {
    console.error(`prerender: no client build at ${shellPath}. Run "vite build" first.`);
    process.exit(1);
  }
  const shell = readFileSync(shellPath, "utf8");
  for (const marker of MARKERS) {
    if (!shell.includes(marker)) {
      console.error(`prerender: index.html lost its "${marker}" marker.`);
      process.exit(1);
    }
  }

  /* A preload that 404s is silent in the browser, so it is loud here. */
  const inDist = (href) =>
    href.startsWith(press.BASE_URL) && existsSync(resolve(dist, href.slice(press.BASE_URL.length)));
  const demand = (what, files) => {
    const missing = files.filter((href) => !inDist(href));
    if (files.length > 0 && missing.length === 0) return;
    console.error(`prerender: ${what} names ${files.length} files to fetch; missing: ${missing.join(", ") || "all"}`);
    process.exit(1);
  };
  demand("the boot script", bootFiles(shell));

  const scripts = {
    layOut: await inlineScript("single/firstPage.inline.ts"),
    stackClock: await inlineScript("prerender/stackClock.inline.ts"),
  };
  const routes = staticRoutes();
  for (const route of routes) {
    const html = withPolicy(documentFor(shell, render(route), scripts), pictureHosts);
    demand(route, preloadedFiles(html));
    for (const file of [fileForRoute(dist, route), slashFileForRoute(dist, route)]) {
      if (!file) continue;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, html);
    }
  }

  for (const cut of shareCuts) {
    const file = resolve(dist, cut.file.slice(1));
    mkdirSync(dirname(file), { recursive: true });
    await cutShareImage(resolve(dist, cut.source.slice(1)), cut).toFile(file);
  }

  /* GitHub Pages has no rewrite layer: an unknown path is served this file
     with a 404 status, and the app decides what to show. It stays a plain shell, default head and empty
     root, because there is no page to print. */
  writeFileSync(resolve(dist, "404.html"), withPolicy(withoutBoot(shell), pictureHosts));
  writeFileSync(resolve(dist, ".nojekyll"), "");

  const listed = sitemapRoutes();
  writeFileSync(resolve(dist, "rss.xml"), feedFor(SITE, FEED, dispatches));
  writeFileSync(resolve(dist, "sitemap.xml"), sitemapFor(SITE, listed));
  writeFileSync(resolve(dist, "robots.txt"), robotsFor(SITE));

  console.log(
    `prerender: ${routes.length} routes printed (${listed.length} in the sitemap), plus ${shareCuts.length} share cards, 404.html, rss.xml, sitemap.xml and robots.txt`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
