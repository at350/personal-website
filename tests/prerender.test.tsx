// @vitest-environment node
/* Deliberately run without a DOM: the press runs under plain Node, so a
   spread that reached for window or document during render would print in
   jsdom and then break the build. Here it fails the test instead. */
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { XMLValidator } from "fast-xml-parser";
import { describe, expect, it } from "vitest";
import { render, sitemapRoutes, staticRoutes } from "@/prerender/entry";
import { SPREADS } from "@/magazine/folio";
import { about, dispatches, siteMeta } from "@/lib/content";
import { BASE_TITLE, FEED, OG_IMAGE, SITE_URL, metaForPath } from "@/lib/route-meta";
import type { Dispatch } from "@/lib/content-types";

interface Bindery {
  MARKERS: readonly string[];
  fileForRoute: (dist: string, route: string) => string;
  documentFor: (shell: string, page: { head: string; body: string }) => string;
  rfc822Day: (isoDay: string) => string;
  feedFor: (site: string, feed: typeof FEED, dispatches: readonly Dispatch[]) => string;
  sitemapFor: (site: string, routes: readonly string[]) => string;
  robotsFor: (site: string) => string;
}

const loadBindery = async (): Promise<Bindery> =>
  (await import(
    /* @vite-ignore */
    pathToFileURL(join(process.cwd(), "scripts", "prerender.mjs")).href
  )) as Bindery;

/* The dev shell, reduced to the seams the bindery cuts at. */
const SHELL = `<!doctype html>
<html>
  <head>
    <!--head:start-->
    <title>Alan Tai</title>
    <!--head:end-->
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;

/* The set the press run must cover, derived independently of the entry so a
   hand list sneaking into either side would show up as a mismatch. */
const expectedRoutes = new Set([
  ...SPREADS.flatMap((def) =>
    def.route ? [def.route, ...(def.aliases ?? [])] : [],
  ),
  "/reader",
  ...dispatches.map((d) => `/writing/${d.id}`),
]);

describe("the press run", () => {
  it("runs with no window or document, as the build does", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");
  });

  it("prints a spread route with its own head and the issue as real markup", () => {
    const { head, body } = render("/about");

    expect(head).toContain(`<title>Letter · ${BASE_TITLE}</title>`);
    expect(head).toContain(`<link rel="canonical" href="${SITE_URL}/about" />`);
    expect(head).toContain(`<meta property="og:url" content="${SITE_URL}/about" />`);
    expect(head).toContain('<meta property="og:type" content="website" />');
    expect(head).toContain(`<meta property="og:image" content="${SITE_URL}/og.png" />`);
    expect(OG_IMAGE.url).toBe(`${SITE_URL}/og.png`);
    /* Every page points feed readers at the feed the build writes. */
    expect(head).toContain(
      `<link rel="alternate" type="application/rss+xml" title="${FEED.title}" href="${SITE_URL}/rss.xml" />`,
    );

    expect(body.startsWith('<div class="prerender">')).toBe(true);
    expect(body).toContain('id="spread-letter"');
    expect(body).toContain(about.heading);
    /* React's hoisted image preloads ride in the head, not the body. */
    expect(head).toContain('rel="preload" as="image"');
    expect(body).not.toContain('rel="preload"');
    /* The static document has no other mode to open, so no mast buttons. */
    expect(body).not.toContain("open as book");
    expect(body).not.toContain("read as pages");
  });

  it("prints the masthead's name as two words", () => {
    /* The two words sit in separate flex items with nothing painted between
       them; a crawler reading the heading as text must still get the name. */
    const { body } = render("/");
    const heading = body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/u)?.[1] ?? "";
    expect(heading.replace(/<[^>]+>/gu, "")).toBe(siteMeta.name.toUpperCase());
  });

  it("links every routed section with a real href a crawler can follow", () => {
    const { body } = render("/");
    const hrefs = new Set(
      [...body.matchAll(/<a\s[^>]*href="([^"]+)"/gu)].map((match) => match[1]),
    );
    for (const def of SPREADS) {
      /* The cover is the root, and the contents page is the table itself:
         nothing in the issue links to it, and the sitemap lists it. */
      if (!def.route || def.route === "/" || def.id === "contents") continue;
      expect(hrefs, def.route).toContain(def.route);
    }
  });

  it("prints a dispatch as an article with its own title", () => {
    const dispatch = dispatches.find((d) => d.id === "why-a-magazine")!;
    const { head, body } = render("/writing/why-a-magazine");

    expect(head).toContain(`<title>${dispatch.title} · ${dispatch.status} · ${BASE_TITLE}</title>`);
    expect(head).toContain('<meta property="og:type" content="article" />');
    expect(head).toContain(
      `<meta name="description" content="${dispatch.status}: ${dispatch.dek}" />`,
    );
    expect(body).toContain(dispatch.title);
    expect(body).toContain('class="prerender"');
    expect(body).not.toContain("P. 404");
  });

  it("prints an alias under its own name but defers its canonical to the spread it shares", () => {
    const { head, body } = render("/colophon");
    expect(head).toContain(`<title>Colophon · ${BASE_TITLE}</title>`);
    expect(head).toContain(`<link rel="canonical" href="${SITE_URL}/contact" />`);
    expect(head).toContain(`<meta property="og:url" content="${SITE_URL}/contact" />`);
    expect(head).not.toContain(`${SITE_URL}/colophon`);
    expect(body).toContain('class="prerender"');
  });

  it("prints the linear reader without any mode switch, deferring to the cover", () => {
    const { head, body } = render("/reader");
    expect(head).toContain(`<title>Reader · ${BASE_TITLE}</title>`);
    expect(head).toContain(`<link rel="canonical" href="${SITE_URL}/" />`);
    expect(body).toContain('class="reader"');
  });

  it("never prints a path the folio does not know", () => {
    expect(() => render("/nowhere")).toThrow(/never prerendered/);
    expect(() => render("/writing/missing")).toThrow(/never prerendered/);
  });

  it("derives every static route from the folio and the dispatches", () => {
    const routes = staticRoutes();
    expect(new Set(routes)).toEqual(expectedRoutes);
    expect(routes.length).toBe(expectedRoutes.size);
  });

  it("has head copy for every static route", () => {
    for (const route of expectedRoutes) {
      const meta = metaForPath(route);
      expect(meta.url).toBe(`${SITE_URL}${meta.path}`);
      expect(meta.title.length).toBeGreaterThan(0);
      expect(meta.description.length).toBeGreaterThan(0);
      expect(meta.type).toBe(route.startsWith("/writing/") ? "article" : "website");
      /* A canonical never chains: it names a printed route that is its own. */
      expect(expectedRoutes.has(meta.path), route).toBe(true);
      expect(metaForPath(meta.path).path, route).toBe(meta.path);
    }
  });

  it("makes every route its own canonical except the two that duplicate a page", () => {
    const deferred = new Map([
      ["/colophon", "/contact"],
      ["/reader", "/"],
    ]);
    for (const route of expectedRoutes) {
      expect(metaForPath(route).path, route).toBe(deferred.get(route) ?? route);
    }
  });

  it("lists only the routes that are their own canonical in the sitemap", () => {
    const listed = sitemapRoutes();
    expect(listed).not.toContain("/colophon");
    expect(listed).not.toContain("/reader");
    expect(new Set(listed)).toEqual(
      new Set(staticRoutes().filter((r) => r !== "/colophon" && r !== "/reader")),
    );
  });

  it("gives every static route its own description, long enough to say something", () => {
    /* A search result prints the description under the title: a shared one
       makes two pages look like one, and a few words leave the engine to
       pick its own snippet. Past ~160 characters it gets cut off. */
    const descriptions = [...expectedRoutes].map((route) => metaForPath(route).description);
    expect(new Set(descriptions).size).toBe(descriptions.length);
    for (const description of descriptions) {
      expect(description.length, description).toBeGreaterThanOrEqual(50);
      expect(description.length, description).toBeLessThanOrEqual(160);
    }
  });

  it("sends an unknown path back to the cover's copy", () => {
    expect(metaForPath("/nowhere")).toMatchObject({ path: "/", title: BASE_TITLE });
    expect(metaForPath("/about/")).toMatchObject({ path: "/about" });
  });

  it("does not let a path deeper than /writing/<slug> borrow the article's head", () => {
    const article = metaForPath("/writing/why-a-magazine");
    expect(article.type).toBe("article");
    expect(metaForPath("/writing/why-a-magazine/")).toEqual(article);

    /* The router matches /writing/:slug only, so the app shows Not Found
       here; the head must not claim otherwise with the article's canonical. */
    const deeper = metaForPath("/writing/why-a-magazine/anything");
    expect(deeper).toMatchObject({ path: "/", url: `${SITE_URL}/`, title: BASE_TITLE, type: "website" });
    expect(metaForPath("/writing/missing")).toMatchObject({ path: "/", type: "website" });
  });
});

describe("the bindery", () => {
  it("lays every route out as a flat file so Pages never redirects onto a slash", async () => {
    const { fileForRoute } = await loadBindery();
    const dist = "/site/dist";
    expect(fileForRoute(dist, "/")).toBe("/site/dist/index.html");
    expect(fileForRoute(dist, "/about")).toBe("/site/dist/about.html");
    expect(fileForRoute(dist, "/writing")).toBe("/site/dist/writing.html");
    expect(fileForRoute(dist, "/writing/why-a-magazine")).toBe(
      "/site/dist/writing/why-a-magazine.html",
    );
    /* Nothing but the cover may be an index.html: a directory per route is
       exactly the layout that earns the redirect. */
    for (const route of staticRoutes()) {
      if (route === "/") continue;
      expect(fileForRoute(dist, route)).not.toMatch(/\/index\.html$/u);
    }
  });

  it("presses a page into the shell by index, so replacement patterns in copy print verbatim", async () => {
    const { documentFor } = await loadBindery();
    const head = `<title>Costs $$ &amp; more</title>`;
    const body = `<div class="prerender"><p>Type $& to keep $' and $\` as written; $$ too.</p></div>`;
    const document = documentFor(SHELL, { head, body });

    expect(document).toContain(`<!--head:start-->\n    ${head}\n    <!--head:end-->`);
    expect(document).toContain(`<div id="root">${body}</div>`);
    expect(document).not.toContain("<title>Alan Tai</title>");
    /* One root, exactly once: a "$&" splice would have printed the marker twice. */
    expect(document.match(/id="root"/gu)).toHaveLength(1);
    expect(document).not.toContain('<div id="root"></div>');
    expect(document).toContain('<script type="module" src="/src/main.tsx"></script>');
  });

  it("presses a real route the same way the build does", async () => {
    const { documentFor } = await loadBindery();
    const page = render("/about");
    const document = documentFor(SHELL, page);
    expect(document).toContain(`<link rel="canonical" href="${SITE_URL}/about" />`);
    expect(document).toContain('<div id="root"><div class="prerender">');
    expect(document.startsWith("<!doctype html>")).toBe(true);
  });

  it("tells crawlers where the sitemap is, and turns none away", async () => {
    const { robotsFor } = await loadBindery();
    const robots = robotsFor(SITE_URL);
    expect(robots).toMatch(/^User-agent: \*$/mu);
    expect(robots).toMatch(/^Allow: \/$/mu);
    expect(robots).not.toMatch(/^Disallow:/mu);
    expect(robots).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
  });

  it("writes a sitemap of exactly the routes it is handed", async () => {
    const { sitemapFor } = await loadBindery();
    const xml = sitemapFor(SITE_URL, sitemapRoutes());
    expect(XMLValidator.validate(xml)).toBe(true);
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/gu)].map((match) => match[1]);
    expect(locs).toEqual(sitemapRoutes().map((route) => `${SITE_URL}${route}`));
  });

  it("dates every feed item and points the feed at itself", async () => {
    const { feedFor, rfc822Day } = await loadBindery();
    const xml = feedFor(SITE_URL, FEED, dispatches);
    expect(XMLValidator.validate(xml)).toBe(true);
    expect(xml).toContain(`<atom:link href="${FEED.url}" rel="self" type="application/rss+xml" />`);
    expect(xml).toContain("<language>en</language>");
    expect(xml).toContain(`<title>${FEED.title}</title>`);

    const dates = [...xml.matchAll(/<pubDate>([^<]+)<\/pubDate>/gu)].map((match) => match[1]);
    expect(dates).toEqual(dispatches.map((d) => rfc822Day(d.published)));
    for (const date of dates) {
      expect(date).toMatch(/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} 00:00:00 GMT$/u);
    }
    expect(rfc822Day("2026-08-13")).toBe("Thu, 13 Aug 2026 00:00:00 GMT");
  });

  it("escapes a dispatch's copy so the feed stays well-formed", async () => {
    const { feedFor } = await loadBindery();
    const xml = feedFor(SITE_URL, FEED, [
      { ...dispatches[0]!, title: "Ink & paper <3", dek: "a > b" },
    ]);
    expect(XMLValidator.validate(xml)).toBe(true);
    expect(xml).toContain("<title>Ink &amp; paper &lt;3</title>");
    expect(xml).toContain("<description>a &gt; b</description>");
  });

  it("refuses a shell that lost a marker", async () => {
    const { documentFor, MARKERS } = await loadBindery();
    expect(MARKERS).toHaveLength(3);
    expect(() =>
      documentFor(SHELL.replace('<div id="root"></div>', "<main></main>"), { head: "", body: "" }),
    ).toThrow(/marker/u);
  });
});
