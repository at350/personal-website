import { afterEach, describe, expect, it } from "vitest";
import { applyMeta } from "@/lib/meta";
import { OG_IMAGE, SITE_URL, metaForPath } from "@/lib/route-meta";
import { shareImageFor } from "@/lib/share-image";

const head = () => document.head;

afterEach(() => {
  head().innerHTML = "";
});

/* The dev shell's head, reduced to the tags the applier rewrites. */
function seedHead() {
  head().innerHTML = `
    <title>Alan Tai</title>
    <meta name="description" content="cover" />
    <link rel="canonical" href="${SITE_URL}/" />
    <meta property="og:title" content="Alan Tai" />
    <meta property="og:description" content="cover" />
    <meta property="og:url" content="${SITE_URL}/" />
    <meta property="og:type" content="website" />
    <meta property="og:image" content="${OG_IMAGE.url}" />
    <meta property="og:image:type" content="${OG_IMAGE.type}" />
    <meta property="og:image:alt" content="cover" />
    <meta name="twitter:title" content="Alan Tai" />
    <meta name="twitter:image" content="${OG_IMAGE.url}" />
    <meta name="twitter:description" content="cover" />
  `;
}

const content = (selector: string) =>
  head().querySelector(selector)?.getAttribute("content");

describe("the client head", () => {
  it("rewrites every tag for the route on screen", () => {
    seedHead();
    applyMeta("/writing/why-a-magazine");
    const meta = metaForPath("/writing/why-a-magazine");

    expect(document.title).toBe(meta.title);
    expect(content('meta[name="description"]')).toBe(meta.description);
    expect(content('meta[property="og:title"]')).toBe(meta.title);
    expect(content('meta[property="og:description"]')).toBe(meta.description);
    expect(content('meta[property="og:url"]')).toBe(meta.url);
    expect(content('meta[property="og:type"]')).toBe("article");
    expect(content('meta[name="twitter:title"]')).toBe(meta.title);
    expect(content('meta[name="twitter:description"]')).toBe(meta.description);
    expect(
      head().querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href,
    ).toBe(meta.url);
  });

  it("shares a case study's own picture, and the plate again after it", () => {
    seedHead();
    applyMeta("/projects/peel");
    const card = shareImageFor("/projects/peel");
    expect(card.url).toBe(`${SITE_URL}/share/peel.jpg`);
    expect(content('meta[property="og:image"]')).toBe(card.url);
    expect(content('meta[name="twitter:image"]')).toBe(card.url);
    expect(content('meta[property="og:image:type"]')).toBe("image/jpeg");
    expect(content('meta[property="og:image:alt"]')).toBe(card.alt);

    applyMeta("/projects");
    expect(content('meta[property="og:image"]')).toBe(OG_IMAGE.url);
    expect(content('meta[property="og:image:type"]')).toBe(OG_IMAGE.type);
    expect(content('meta[property="og:image:alt"]')).toBe(OG_IMAGE.alt);
  });

  it("adds a canonical when the head has none", () => {
    head().innerHTML = "<title>x</title>";
    applyMeta("/about");
    expect(
      head().querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href,
    ).toBe(`${SITE_URL}/about`);
  });

  it("keeps an alias's own title but defers its canonical to the spread it shares", () => {
    seedHead();
    applyMeta("/colophon");
    expect(document.title).toBe(metaForPath("/colophon").title);
    expect(document.title).toMatch(/^How Alan Tai/u);
    expect(
      head().querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href,
    ).toBe(`${SITE_URL}/contact`);
    expect(content('meta[property="og:url"]')).toBe(`${SITE_URL}/contact`);
  });
});
