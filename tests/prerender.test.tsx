// @vitest-environment node
/* Deliberately run without a DOM: the press runs under plain Node, so a
   spread that reached for window or document during render would print in
   jsdom and then break the build. Here it fails the test instead. */
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { XMLValidator } from "fast-xml-parser";
import type { Sharp } from "sharp";
import { describe, expect, it } from "vitest";
import { render, sitemapRoutes, staticRoutes } from "@/prerender/entry";
import { SPREADS } from "@/magazine/folio";
import { caseStudies, caseStudyPath } from "@/lib/case-studies";
import { about, dispatches, siteMeta } from "@/lib/content";
import { shareCuts } from "@/lib/share-image";
import { BASE_TITLE, FEED, OG_IMAGE, SITE_URL, metaForPath } from "@/lib/route-meta";
import type { Dispatch } from "@/lib/content-types";

interface Bindery {
  MARKERS: readonly string[];
  fileForRoute: (dist: string, route: string) => string;
  slashFileForRoute: (dist: string, route: string) => string | null;
  documentFor: (
    shell: string,
    page: { head: string; body: string; gate?: string; firstPage?: string; standsIn?: boolean },
    scripts?: { layOut?: string; stackClock?: string },
  ) => string;
  preloadedFiles: (html: string) => string[];
  rfc822Day: (isoDay: string) => string;
  feedFor: (site: string, feed: typeof FEED, dispatches: readonly Dispatch[]) => string;
  sitemapFor: (site: string, routes: readonly string[]) => string;
  robotsFor: (site: string) => string;
  cutShareImage: (source: string, size: { width: number; height: number }) => Sharp;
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
  ...caseStudies.map((study) => `/projects/${study.id}`),
]);

const CASES = caseStudies.map(({ id }) => caseStudyPath(id));
const isArticle = (route: string) => /^\/(writing|projects)\//.test(route);

describe("the press run", { timeout: 30_000 }, () => {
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
    expect(body).not.toContain('rel="preload"');
    expect(body.match(/<img /g)!.length).toBeGreaterThan(20);
    /* The static document has no other mode to open, so no mast buttons. */
    expect(body).not.toContain("open as book");
    expect(body).not.toContain("read as pages");
  });

  it("gives every case study a share card of its own, cut to the size its head says", async () => {
    const { cutShareImage } = await loadBindery();
    expect(shareCuts).toHaveLength(caseStudies.length);
    for (const [index, { id }] of caseStudies.entries()) {
      const { source, file, width, height } = shareCuts[index]!;
      const { head } = render(`/projects/${id}`);
      expect(head).toContain(`<meta property="og:image" content="${SITE_URL}${file}" />`);
      expect(head).toContain(`<meta name="twitter:image" content="${SITE_URL}${file}" />`);
      expect(head).toContain(`<meta property="og:image:type" content="image/jpeg" />`);
      const { info } = await cutShareImage(join(process.cwd(), "public", source), { width, height })
        .toBuffer({ resolveWithObject: true });
      expect(info, id).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
    }
  });

  /* The stack is hidden once JavaScript runs, so nothing in it may download
     but what its page fetches anyway; and that must not be marked lazy, or
     WebKit loads it a second time for the app. */
  it("holds back every picture in the stack but the ones its page already asks for", () => {
    for (const route of ["/", "/reader", "/about", "/projects", "/library", "/writing/why-a-magazine", ...CASES]) {
      const { head, body } = render(route);
      const images = [...body.matchAll(/<img [^>]*>/gu)].map(([tag]) => ({
        src: /src="([^"]+)"/u.exec(tag)![1]!,
        loading: [...tag.matchAll(/loading="([^"]+)"/gu)].map((match) => match[1]),
      }));
      const asked = [...head.matchAll(/<link rel="preload" as="image" href="([^"]+)"[^>]*>/gu)].map(
        (match) => match[1],
      );
      for (const { src, loading } of images) {
        expect(loading, `${route} ${src}`).toEqual(asked.includes(src) ? [] : ["lazy"]);
      }
      expect(images.filter(({ loading }) => loading.length === 0).length, route).toBeGreaterThanOrEqual(
        asked.length,
      );
    }
  });

  describe("asks ahead for the files of the pages a route opens on", () => {
    const BOOK = "(min-width: 900px) and (hover: hover) and (pointer: fine)";
    /** The files a route's head names, everyone's and then the book's own. */
    const asks = (route: string, as: "image" | "font") => {
      const links = [...render(route).head.matchAll(/<link rel="preload"[^>]*>/gu)].map(([link]) => ({
        as: /as="([^"]+)"/u.exec(link)![1],
        name: /href="([^"]+)"/u.exec(link)![1]!.split("/").at(-1)!,
        media: /media="([^"]+)"/u.exec(link)?.[1],
        cors: /crossorigin/u.test(link),
      }));
      const mine = links.filter((link) => link.as === as);
      /* A font asked for without CORS is fetched twice. */
      expect(links.every((link) => link.cors === (link.as === "font"))).toBe(true);
      expect(mine.every((link) => link.media === undefined || link.media === BOOK)).toBe(true);
      const names = (media?: string) => mine.filter((l) => l.media === media).map((l) => l.name);
      return { everyone: names(), book: names(BOOK) };
    };

    it("its pictures, the facing page's for the book alone", () => {
      expect(asks("/", "image")).toEqual({ everyone: ["cover-fold.webp"], book: [] });
      expect(asks("/reader", "image")).toEqual({ everyone: ["cover-fold.webp"], book: [] });
      expect(asks("/about", "image")).toEqual({ everyone: [], book: ["alan-headshot.webp"] });
      expect(asks("/projects", "image").everyone).toHaveLength(
        render("/projects").firstPage.match(/<img /gu)!.length,
      );
      for (const route of ["/resume", "/library", "/writing/why-a-magazine"]) {
        expect(asks(route, "image"), route).toEqual({ everyone: [], book: [] });
      }
      for (const { id, opening } of caseStudies) {
        const first = opening.src.split("/").at(-1);
        expect(asks(caseStudyPath(id), "image"), id).toEqual({ everyone: [first], book: [] });
      }
    });

    it("its fonts, and never one twice", () => {
      for (const route of staticRoutes()) {
        const { everyone, book } = asks(route, "font");
        const all = [...everyone, ...book];
        expect(new Set(all).size, route).toBe(all.length);
        /* A case study has no mono type, so it would wait for nothing. */
        expect(all.includes("ServerMono-Regular.woff2"), route).toBe(!CASES.includes(route));
        expect(all, route).toContain("newsreader-latin-400-normal.woff2");
        /* The loader is set in Tanker, wherever the book opens. */
        if (render(route).gate) expect(all, route).toContain("Tanker-Regular.woff2");
      }
      expect(asks("/about", "font")).toEqual({
        everyone: [
          "ServerMono-Regular.woff2",
          "newsreader-latin-400-normal.woff2",
          "Zodiak-Variable.woff2",
          "Zodiak-VariableItalic.woff2",
        ],
        book: ["Tanker-Regular.woff2", "ApfelGrotezk-Mittel.woff2"],
      });
    });

    it("and has a list for every spread with an address", () => {
      for (const { id, route } of SPREADS) {
        if (route) expect(asks(route, "font").everyone.length, id).toBeGreaterThan(2);
      }
    });

    it("which the press can read back, to check that each one is there", async () => {
      const { documentFor, preloadedFiles } = await loadBindery();
      const named = preloadedFiles(documentFor(SHELL, render("/about")));
      expect(named).toHaveLength(7);
      expect(named).toContain("/fonts/Zodiak-Variable.woff2");
      expect(named).toContain("/images/about/alan-headshot.webp");
    });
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
      expect(meta.type).toBe(isArticle(route) ? "article" : "website");
      /* A canonical never chains: it names a printed route that is its own. */
      expect(expectedRoutes.has(meta.path), route).toBe(true);
      expect(metaForPath(meta.path).path, route).toBe(meta.path);
    }
  });

  it("makes every route its own canonical except the three that duplicate a page", () => {
    const deferred = new Map([
      ["/colophon", "/contact"],
      ["/writing", "/contact"],
      ["/reader", "/"],
    ]);
    for (const route of expectedRoutes) {
      expect(metaForPath(route).path, route).toBe(deferred.get(route) ?? route);
    }
  });

  it("lists only the routes that are their own canonical in the sitemap", () => {
    const listed = sitemapRoutes();
    expect(listed).not.toContain("/colophon");
    expect(listed).not.toContain("/writing");
    expect(listed).not.toContain("/reader");
    expect(new Set(listed)).toEqual(
      new Set(staticRoutes().filter((r) => !["/colophon", "/writing"].includes(r) && r !== "/reader")),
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
    /* Nothing but the cover may have an index.html as its own file: a
       directory without the flat file is the layout that earns the redirect. */
    for (const route of staticRoutes()) {
      if (route === "/") continue;
      expect(fileForRoute(dist, route)).not.toMatch(/\/index\.html$/u);
    }
  });

  it("lays a second copy where an address with a slash on the end looks for it", async () => {
    const { slashFileForRoute } = await loadBindery();
    const dist = "/site/dist";
    expect(slashFileForRoute(dist, "/")).toBeNull();
    expect(slashFileForRoute(dist, "/about")).toBe("/site/dist/about/index.html");
    expect(slashFileForRoute(dist, "/writing/why-a-magazine")).toBe(
      "/site/dist/writing/why-a-magazine/index.html",
    );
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
    expect(document).toContain('<div id="root"><div class="entry-press"><div class="entry-stage" aria-busy="true">');
    expect(document).toContain('</div><div class="prerender">');
    /* The phone's page waits as text, just ahead of the script that opens it. */
    const scripts = { layOut: "layOut()", stackClock: "stackClock()" };
    expect(documentFor(SHELL, page, scripts)).toContain(
      `<script type="text/plain" id="first-page">${page.firstPage}</script><script>layOut()</script><div id="root">`,
    );
    expect(() => documentFor(SHELL, { ...page, firstPage: "<p>a</p><script>b</script>" })).toThrow(/script/u);
    /* A stack someone may read before the app is there gets their clock. */
    expect(documentFor(SHELL, page, scripts)).not.toContain("stackClock()");
    for (const route of ["/", "/reader"]) {
      expect(documentFor(SHELL, render(route), scripts), route).toContain(
        "</div><script>stackClock()</script></div>",
      );
    }
    /* The loader counts the faces the book opens on; the cover is one. */
    expect(document).toContain('entry-loader__count mono-label">00/02<');
    expect(render("/").gate).toContain('mono-label">00/01<');
    expect(document.startsWith("<!doctype html>")).toBe(true);
  });

  /* Many scrapers read a page with a parser that has never heard of an inert
     element. All it can skip is a script. */
  it("says everything once to a parser that knows nothing about the phone's page", async () => {
    const { documentFor } = await loadBindery();
    for (const route of staticRoutes()) {
      const read = documentFor(SHELL, render(route)).replace(/<script[^]*?<\/script>/gu, "");
      expect(read.match(/<main[\s>]/gu), route).toHaveLength(1);
      expect(read.match(/<h1[\s>]/gu)!.length, route).toBe(render(route).body.match(/<h1[\s>]/gu)!.length);
    }
  });

  it("gives the boot script and the entry gate only to pages that open the issue", async () => {
    const { documentFor } = await loadBindery();
    const boot = "<!--boot:start--><script>preload()</script><!--boot:end-->";
    const shell = SHELL.replace("<!--head:end-->", `<!--head:end-->${boot}`);
    for (const route of staticRoutes()) {
      const document = documentFor(shell, render(route));
      const opensIssue = route !== "/reader" && !isArticle(route);
      expect(document.includes("preload()"), route).toBe(opensIssue);
      expect(document.includes("entry-press"), route).toBe(opensIssue);
      expect(document.includes('classList.add("js")'), route).toBe(!opensIssue);
    }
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
