import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  fromAnyApiInstagramReels,
  fromAnyApiLinkedIn,
  fromAnyApiX,
  fromGoodreadsRss,
  fromLetterboxdRss,
  fromSubstackRss,
  fromXApi,
} from "@/lib/media/normalize";
import { MEDIA_SEED } from "@/lib/media/seed";
import { loadMedia, mergeMedia } from "@/lib/media/store";
import { MediaItemSchema, type MediaItem } from "@/lib/media/types";

const fixture = (name: string): string =>
  readFileSync(join(process.cwd(), "tests", "fixtures", name), "utf8");

/**
 * The cron script, imported on disk. jsdom serves import.meta.url over http:,
 * which the ESM loader refuses, so reach it through the filesystem. Importing
 * it does not start a refresh — the script guards on being the entry point.
 */
interface RefreshScript {
  fromAnyApiX: (json: unknown, handle?: string) => unknown[];
  fromAnyApiLinkedIn: (json: unknown) => unknown[];
  fromAnyApiInstagramReels: (json: unknown, handle?: string) => unknown[];
  thumbFileName: (src: string) => string;
  fromGoodreadsRss: (xml: string, shelf?: string) => unknown[];
  fromLetterboxdRss: (xml: string) => unknown[];
  anyapiDue: (env: Record<string, string>, now?: Date) => boolean;
  snapshotUnchanged: (previous: unknown[], next: unknown[]) => boolean;
  carriedUnconfigured: (previous: unknown[], feedNames: string[]) => unknown[];
  isRssDocument: (xml: unknown) => boolean;
  assertRssBody: (xml: unknown, label: string) => string;
}

const loadScript = async (): Promise<RefreshScript> =>
  (await import(
    /* @vite-ignore */
    pathToFileURL(join(process.cwd(), "scripts", "refresh-media.mjs")).href
  )) as RefreshScript;

/** Shapes a broken or throttled AnyAPI response can actually take. */
const GARBAGE: unknown[] = [
  null,
  undefined,
  "nope",
  "<html><body>429 Too Many Requests</body></html>",
  {},
  { error: "missing credential", code: "unauthorized" },
  { output: { found: false, data: null } },
  { output: { found: true, data: { tweets: [], nextCursor: null } } },
  { output: { data: { tweets: "not an array" } } },
];

const makeItem = (
  overrides: Partial<MediaItem> & { id: string; title: string },
): MediaItem =>
  MediaItemSchema.parse({ source: "web", kind: "link", ...overrides });

/** What Goodreads sends as `book_large_image_url` for a book with no cover. */
const NOPHOTO_SRC =
  "https://s.gr-assets.com/assets/nophoto/book/111x148-bcc042a9c91a29c1d680899eff700a03.png";

/** One cover-less book beside one whose real cover arrives without a size. */
const NOPHOTO_XML = `<?xml version="1.0"?>
  <rss><channel>
    <item>
      <title>No Cover On File</title>
      <link>https://www.goodreads.com/review/show/4</link>
      <book_id>4</book_id>
      <book_large_image_url><![CDATA[${NOPHOTO_SRC}]]></book_large_image_url>
    </item>
    <item>
      <title>Bare Cover</title>
      <link>https://www.goodreads.com/review/show/5</link>
      <book_id>5</book_id>
      <book_large_image_url><![CDATA[https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1347360991l/1358.jpg]]></book_large_image_url>
    </item>
  </channel></rss>`;

describe("fromLetterboxdRss", () => {
  const items = fromLetterboxdRss(fixture("letterboxd.rss.xml"));

  it("parses every item with source and kind", () => {
    expect(items).toHaveLength(3);
    for (const item of items) {
      expect(item.source).toBe("letterboxd");
      expect(item.kind).toBe("film");
    }
  });

  it("extracts clean title, year, and namespaced rating", () => {
    expect(items[0]).toMatchObject({
      title: "Past Lives",
      year: 2023,
      rating: 4.5,
      url: "https://letterboxd.com/alantai/film/past-lives/",
      publishedAt: "2026-08-01T08:04:12.000Z",
    });
  });

  it("derives title, year, and ★★★½ = 3.5 from the title when namespace fields are absent", () => {
    expect(items[1]).toMatchObject({
      title: "Perfect Days",
      year: 2023,
      rating: 3.5,
    });
  });

  it("records the night it was watched, not just when the entry posted", () => {
    // Both dates are kept: the diary's watched date is the fact the plate
    // prints, and it can sit days behind the post date (see the review below).
    expect(items[0]).toMatchObject({
      publishedAt: "2026-08-01T08:04:12.000Z",
      watchedAt: "2026-08-01T00:00:00.000Z",
      isRewatch: false,
    });
    expect(items[1]?.watchedAt).toBe("2026-07-19T00:00:00.000Z");
  });

  it("keeps a review verbatim and flags the rewatch", () => {
    expect(items[2]).toMatchObject({
      title: "In the Mood for Love",
      year: 2000,
      rating: 5,
      isRewatch: true,
      watchedAt: "2026-07-12T00:00:00.000Z",
      excerpt: "Every frame is a held breath & the score does the rest.",
    });
  });

  it("leaves a plain watch with no excerpt to print", () => {
    // Description is only the poster and "Watched on …" furniture.
    expect(items[0]?.excerpt).toBeUndefined();
    expect(items[1]?.excerpt).toBeUndefined();
  });

  it("truncates a long review to 280 characters", () => {
    const body = Array.from({ length: 80 }, (_, i) => `word${i}`).join(" ");
    const xml = `<?xml version="1.0"?>
      <rss xmlns:letterboxd="https://letterboxd.com"><channel>
        <item>
          <title>Long One, 2021 - ★★★★</title>
          <link>https://letterboxd.com/alantai/film/long-one/</link>
          <description><![CDATA[ <p><img src="https://a.ltrbxd.com/p.jpg"/></p> <p>${body}</p> ]]></description>
        </item>
      </channel></rss>`;
    const excerpt = fromLetterboxdRss(xml)[0]?.excerpt ?? "";
    expect(excerpt.length).toBeLessThanOrEqual(280);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(excerpt).not.toContain("<");
    expect(excerpt).not.toContain("ltrbxd");
  });

  it("pulls the poster out of the description html", () => {
    expect(items[0]?.image).toMatchObject({
      src: "https://a.ltrbxd.com/resized/film-poster/8/5/2/1/2/9/852129-past-lives-0-600-0-900-crop.jpg",
    });
    expect(items[0]?.image?.alt).toContain("Past Lives");
  });

  it("returns [] on malformed or empty xml", () => {
    expect(fromLetterboxdRss("this is << not xml >>")).toEqual([]);
    expect(fromLetterboxdRss("")).toEqual([]);
    expect(fromLetterboxdRss("<html><body>404</body></html>")).toEqual([]);
  });

  it("drops a bad item without killing the batch", () => {
    const xml = `<?xml version="1.0"?>
      <rss xmlns:letterboxd="https://letterboxd.com"><channel>
        <item>
          <title>Good Film, 2020 - ★★★</title>
          <link>https://letterboxd.com/alantai/film/good-film/</link>
        </item>
        <item><description>no title at all</description></item>
      </channel></rss>`;
    const parsed = fromLetterboxdRss(xml);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      title: "Good Film",
      year: 2020,
      rating: 3,
      isRewatch: false,
    });
    expect(parsed[0]?.watchedAt).toBeUndefined();
  });
});

describe("fromGoodreadsRss", () => {
  it("gives a bare cover URL the CDN's large-width suffix and leaves sized ones alone", () => {
    // A bare URL is the full scan (one weighed 2.5 MB); the sized twin is
    // what the plate wants, and the CDN honours the suffix on every cover.
    const items = fromGoodreadsRss(fixture("goodreads.rss.xml"));
    const bySrc = items.map((item) => item.image?.src);
    expect(bySrc).toContain(
      "https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1347360991l/1358._SX318_.jpg",
    );
    expect(bySrc).toContain(
      "https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1719396734l/127280527._SX318_.jpg",
    );
    expect(bySrc).toContain(
      "https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1545854312l/12609433._SY475_.jpg",
    );
    expect(bySrc.some((src) => src?.endsWith("/1358.jpg"))).toBe(false);
  });

  const items = fromGoodreadsRss(fixture("goodreads.rss.xml"));
  const reading = fromGoodreadsRss(
    fixture("goodreads-reading.rss.xml"),
    "currently-reading",
  );

  it("parses every item with source and kind", () => {
    expect(items).toHaveLength(3);
    for (const item of items) {
      expect(item.source).toBe("goodreads");
      expect(item.kind).toBe("book");
      expect(item.id).toMatch(/^goodreads:\d+$/);
      expect(MediaItemSchema.safeParse(item).success).toBe(true);
    }
  });

  it("reads title, author, link, and the day it was finished", () => {
    expect(items[0]).toMatchObject({
      id: "goodreads:127280527",
      title: "Big Ideas, Little Pictures: Explaining the World One Sketch at a Time",
      author: "Jono Hey",
      url: "https://www.goodreads.com/review/show/7869033955?utm_medium=api&utm_source=rss",
      publishedAt: "2025-10-29T15:34:46.000Z",
      readAt: "2025-10-29T00:00:00.000Z",
      rating: 5,
      excerpt: "super cool",
      isReading: false,
    });
  });

  it("treats Goodreads' rating 0 as unrated, not as zero stars", () => {
    expect(items[1]?.title).toBe("Encomium of Helen");
    expect(items[1]?.rating).toBeUndefined();
    expect(items[1]?.excerpt).toBe("making my way through critical works");
  });

  it("leaves readAt unset when the shelf carries no finish date", () => {
    expect(items[1]?.readAt).toBeUndefined();
    expect(items[1]?.publishedAt).toBe("2025-10-24T02:11:11.000Z");
  });

  it("leaves an empty review with no excerpt to print", () => {
    expect(items[2]?.title).toContain("The Power of Habit");
    expect(items[2]?.excerpt).toBeUndefined();
    expect(items[2]?.rating).toBe(5);
    expect(items[2]?.readAt).toBe("2025-10-21T00:00:00.000Z");
  });

  it("keeps a first-edition year only when the schema can hold it", () => {
    // Gorgias arrives as -380; sending that through would drop the whole
    // item, so the year is left off and the book stays in the library.
    expect(items[1]?.year).toBeUndefined();
    expect(items[2]?.year).toBe(2012);
    expect(items[0]?.year).toBeUndefined(); // feed sent an empty element
  });

  it("uses the large cover with an alt that names the book", () => {
    expect(items[0]?.image).toEqual({
      src: "https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1719396734l/127280527._SX318_.jpg",
      alt: "Cover of Big Ideas, Little Pictures: Explaining the World One Sketch at a Time",
    });
  });

  it("marks the currently-reading shelf as an open book", () => {
    expect(reading).toHaveLength(1);
    expect(reading[0]).toMatchObject({
      id: "goodreads:30659",
      title: "Meditations",
      author: "Marcus Aurelius",
      isReading: true,
    });
    expect(reading[0]?.readAt).toBeUndefined();
    expect(reading[0]?.rating).toBeUndefined();
    expect(reading[0]?.year).toBeUndefined(); // published 180, pre-schema
    expect(fromGoodreadsRss(fixture("goodreads-reading.rss.xml"))[0]?.isReading).
      toBe(false);
  });

  it("strips the light html a review may carry and truncates to 280", () => {
    const body = Array.from({ length: 80 }, (_, i) => `word${i}`).join(" ");
    const xml = `<?xml version="1.0"?>
      <rss><channel>
        <item>
          <title>Long One</title>
          <link>https://www.goodreads.com/review/show/1</link>
          <book_id>1</book_id>
          <user_review><![CDATA[First line.<br/>${body} &amp; more]]></user_review>
        </item>
      </channel></rss>`;
    const excerpt = fromGoodreadsRss(xml)[0]?.excerpt ?? "";
    expect(excerpt.startsWith("First line. word0")).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(280);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(excerpt).not.toContain("<");
  });

  it("returns [] on malformed or empty xml", () => {
    expect(fromGoodreadsRss("this is << not xml >>")).toEqual([]);
    expect(fromGoodreadsRss("")).toEqual([]);
    expect(fromGoodreadsRss("<html><body>404</body></html>")).toEqual([]);
  });

  it("leaves the stock nophoto placeholder alone but still sizes a bare /books/ cover", () => {
    // Goodreads sends the placeholder for a book with no cover on file. It
    // has no sized twin — the CDN answers 404 for `…._SX318_.png` — so the
    // bare placeholder must reach the plate as-is, while a real cover under
    // /books/ still gains the large width it always did.
    const [placeholder, bare] = fromGoodreadsRss(NOPHOTO_XML);
    expect(placeholder?.image?.src).toBe(NOPHOTO_SRC);
    expect(bare?.image?.src).toBe(
      "https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1347360991l/1358._SX318_.jpg",
    );
  });

  it("drops a bad item without killing the batch", () => {
    const xml = `<?xml version="1.0"?>
      <rss><channel>
        <item>
          <title>Good Book</title>
          <link>https://www.goodreads.com/review/show/2</link>
          <book_id>2</book_id>
          <user_rating>3</user_rating>
        </item>
        <item><author_name>no title at all</author_name></item>
      </channel></rss>`;
    const parsed = fromGoodreadsRss(xml);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ title: "Good Book", rating: 3 });
  });
});

describe("fromSubstackRss", () => {
  const items = fromSubstackRss(fixture("substack.rss.xml"));

  it("parses title, link, author, and ISO date", () => {
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      source: "substack",
      kind: "article",
      title: "On slow software",
      url: "https://alantai.substack.com/p/on-slow-software",
      author: "Alan Tai",
      publishedAt: "2026-08-04T16:30:00.000Z",
    });
  });

  it("strips html from the excerpt and truncates to 280 chars", () => {
    const excerpt = items[0]?.excerpt ?? "";
    expect(excerpt.length).toBeLessThanOrEqual(280);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(excerpt).toContain("slow software");
    expect(excerpt).toContain("&"); // entity decoded
    expect(excerpt).not.toContain("<");
  });

  it("keeps short excerpts verbatim and image absent without an enclosure", () => {
    expect(items[1]?.excerpt).toBe(
      "A quick tour of the tiny scripts holding this site together.",
    );
    expect(items[1]?.image).toBeUndefined();
  });

  it("uses the enclosure as the image", () => {
    expect(items[0]?.image?.src).toContain("substackcdn.com");
  });

  it("returns [] on malformed xml", () => {
    expect(fromSubstackRss("<<<")).toEqual([]);
  });
});

describe("fromXApi", () => {
  const longText = Array.from({ length: 120 }, (_, index) => `word${index}`).join(" ");
  const payload = {
    data: [
      {
        id: "9000000000000000001",
        text: longText,
        created_at: "2026-08-11T07:17:42.000Z",
      },
      { id: "9000000000000000002", text: "short post" },
    ],
    meta: { result_count: 2 },
  };

  it("normalizes tweets into posts", () => {
    const items = fromXApi(payload);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: "x:9000000000000000001",
      source: "x",
      kind: "post",
      url: "https://x.com/alan_tai1/status/9000000000000000001",
      author: "@alan_tai1",
      publishedAt: "2026-08-11T07:17:42.000Z",
    });
    expect(items[1]?.title).toBe("short post");
    expect(items[1]?.excerpt).toBeUndefined();
  });

  it("splits a long post into non-overlapping title and excerpt copy", () => {
    const [item] = fromXApi(payload);
    expect(item?.title.length).toBeLessThanOrEqual(60);
    expect(item?.excerpt?.length).toBeLessThanOrEqual(500);
    expect(item?.excerpt?.startsWith(item.title.replace(/…$/, ""))).toBe(false);
  });

  it("returns [] on garbage or missing data", () => {
    expect(fromXApi(null)).toEqual([]);
    expect(fromXApi("nope")).toEqual([]);
    expect(fromXApi({})).toEqual([]);
    expect(fromXApi({ data: [{ id: "1" }] })).toEqual([]); // no text
  });
});

describe("fromAnyApiX", () => {
  // A real `POST /v1/run/twitter.user_posts` body, trimmed to eight posts and
  // scrubbed of the account-scoped cursor. Two of them are reposts.
  const captured: unknown = JSON.parse(fixture("anyapi.x.user_posts.json"));
  const items = fromAnyApiX(captured);

  const post = (fields: Record<string, unknown>) => ({
    output: { found: true, data: { tweets: [fields], nextCursor: null } },
  });

  it("normalizes the captured timeline into schema-valid posts", () => {
    expect(items).toHaveLength(6);
    for (const item of items) {
      expect(item.source).toBe("x");
      expect(item.kind).toBe("post");
      // Stable across runs, and deliberately collides with the four seeded
      // `x:<id>` posts so the seed keeps winning those.
      expect(item.id).toMatch(/^x:\d+$/);
      expect(MediaItemSchema.safeParse(item).success).toBe(true);
      expect(item.title.length).toBeLessThanOrEqual(200);
      expect(item.excerpt?.length ?? 0).toBeLessThanOrEqual(500);
    }
  });

  it("derives the byline from each post URL rather than assuming it", () => {
    for (const item of items) {
      expect(item.author).toBe("@alan_tai1");
      expect(item.url).toBe(
        `https://x.com/alan_tai1/status/${item.id.slice(2)}`,
      );
    }
  });

  it("reads createdUtc epoch seconds, which the shared isoDate cannot", () => {
    // Regression guard. AnyAPI sends `createdUtc: 1787008275`, and
    // `new Date("1787008275")` is Invalid Date — reusing isoDate here would
    // strip publishedAt from every post and sink the feed to the bottom of
    // the library instead of leading it.
    expect(items.find((item) => item.id === "x:2089490269695877177")).
      toMatchObject({ publishedAt: "2026-08-17T23:11:15.000Z" });
    for (const item of items) {
      expect(item.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
    }
  });

  it("drops reposts so a stranger's words never carry Alan's byline", () => {
    for (const item of items) {
      expect(item.title.startsWith("RT @")).toBe(false);
    }
    expect(fromAnyApiX(post({
      id: "1",
      url: "https://x.com/alan_tai1/status/1",
      text: "RT @someone_else: my entire feed is just people complaining",
      createdUtc: 1787071196,
    }))).toEqual([]);
  });

  it("strips X's trailing t.co furniture but keeps a link written inline", () => {
    // "my fav https://t.co/Zl2bNy4Ru6" — the shortlink is the attached media,
    // not copy, and left in it becomes the whole headline.
    expect(items.find((item) => item.id === "x:2087716252676771992")).
      toMatchObject({ title: "my fav" });
    const inline = items.find((item) => item.id === "x:2088145901445599539");
    expect(`${inline?.title ?? ""} ${inline?.excerpt ?? ""}`).
      toContain("canvasui.dev");
    for (const item of items) {
      expect(item.title).not.toContain("t.co/");
      expect(item.excerpt ?? "").not.toContain("t.co/");
    }
  });

  it("drops a media-only post, which has no copy left of its own", () => {
    expect(fromAnyApiX(post({
      id: "2",
      url: "https://x.com/alan_tai1/status/2",
      text: "https://t.co/AbCd1234",
      createdUtc: 1787071196,
    }))).toEqual([]);
  });

  it("leaves image unset: this endpoint returns no media URLs", () => {
    // Documented, not aspirational — the SKU's payload carries no photo or
    // video field, so there is nothing for mirrorThumbnails() to localize.
    for (const item of items) expect(item.image).toBeUndefined();
  });

  it("splits a long post into non-overlapping title and excerpt copy", () => {
    const text = Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ");
    const [item] = fromAnyApiX(post({
      id: "3",
      url: "https://x.com/alan_tai1/status/3",
      text,
      createdUtc: 1787071196,
    }));
    expect(item?.title.length).toBeLessThanOrEqual(200);
    expect(item?.excerpt?.length).toBeLessThanOrEqual(500);
    expect(item?.excerpt?.endsWith("…")).toBe(true);
    expect(item?.excerpt?.startsWith(item.title.replace(/…$/, ""))).toBe(false);
  });

  it("decodes the entities X escapes into the post text", () => {
    const [item] = fromAnyApiX(post({
      id: "4",
      url: "https://x.com/alan_tai1/status/4",
      text: "1,400 students &amp; 52 companies",
      createdUtc: 1787071196,
    }));
    expect(item?.title).toBe("1,400 students & 52 companies");
  });

  it("falls back to the requested handle when a record carries no URL", () => {
    const [item] = fromAnyApiX(
      post({ id: "5", text: "hello", createdUtc: 1787071196 }),
      "alan_tai1",
    );
    expect(item).toMatchObject({
      author: "@alan_tai1",
      url: "https://x.com/alan_tai1/status/5",
    });
  });

  it("accepts a bare output as well as the full response envelope", () => {
    expect(fromAnyApiX((captured as { output: unknown }).output)).
      toEqual(items);
  });

  it("returns [] on garbage, an error body, or a changed shape", () => {
    for (const bad of GARBAGE) expect(fromAnyApiX(bad)).toEqual([]);
  });

  it("drops one bad record without killing the batch", () => {
    const good = (index: number) => ({
      id: `90000000000000000${index}`,
      url: `https://x.com/alan_tai1/status/90000000000000000${index}`,
      text: `a perfectly fine post ${index}`,
      createdUtc: 1787071196,
    });
    const parsed = fromAnyApiX({
      output: {
        found: true,
        data: {
          tweets: [
            good(1),
            { id: "2", url: "https://x.com/alan_tai1/status/2" }, // no text
            { text: "no id at all" },
            null,
            "not an object",
            { id: "3", text: "", createdUtc: 1787071196 },
            good(2),
          ],
          nextCursor: null,
        },
      },
    });
    expect(parsed).toHaveLength(2);
    expect(parsed.map((item) => item.title)).toEqual([
      "a perfectly fine post 1",
      "a perfectly fine post 2",
    ]);
  });
});

describe("refresh-media.mjs / normalize.ts parity", () => {
  it("normalizes AnyAPI bodies identically to the app's normalizer", async () => {
    // Invariant: the .mjs duplicates normalize.ts so it can run under plain
    // node. Drift there is silent — the cron would write a snapshot the app
    // then parses differently — so compare the two on the same inputs.
    // Round-tripping through JSON and the schema is exactly what the script
    // writes and store.ts reads back.
    const script = await loadScript();

    const inputs: unknown[] = [
      JSON.parse(fixture("anyapi.x.user_posts.json")),
      ...GARBAGE,
      {
        output: {
          data: {
            tweets: [
              { id: "1", text: "RT @a_person: not ours", createdUtc: 1787071196 },
              { id: "2", text: "https://t.co/OnlyMedia", createdUtc: 1787071196 },
              { id: "3", text: "kept &amp; counted", createdUtc: 1787071196 },
              { id: "4", text: "no date at all" },
              { id: "5", text: "x".repeat(900), createdUtc: 1787071196 },
            ],
          },
        },
      },
    ];

    for (const input of inputs) {
      const viaScript = script
        .fromAnyApiX(input, "alan_tai1")
        .map((item) => MediaItemSchema.parse(JSON.parse(JSON.stringify(item))));
      expect(viaScript).toEqual(fromAnyApiX(input, "alan_tai1"));
    }
  });

  it("normalizes LinkedIn bodies identically to the app's normalizer", async () => {
    const script = await loadScript();
    const inputs: unknown[] = [
      JSON.parse(fixture("anyapi.linkedin.profile_posts.json")),
      ...GARBAGE,
      {
        output: {
          data: {
            items: [
              { id: "1", repostText: "not ours", createdUtc: 1781138598 },
              { id: "2", text: "kept &amp; counted", createdUtc: 1781138598 },
              { id: "3", text: "no date at all" },
              { id: "4", text: "x".repeat(900), createdUtc: 1781138598 },
              {
                id: "5",
                text: "video only",
                images: [],
                videoThumbnail: "https://media.licdn.com/v.jpg",
                createdUtc: 1781138598,
              },
              {
                id: "6",
                text: "bad dimensions",
                images: [{ url: "https://media.licdn.com/i.jpg", width: 0, height: 1.5 }],
                createdUtc: 1781138598,
              },
            ],
          },
        },
      },
    ];

    for (const input of inputs) {
      const viaScript = script
        .fromAnyApiLinkedIn(input)
        .map((item) => MediaItemSchema.parse(JSON.parse(JSON.stringify(item))));
      expect(viaScript).toEqual(fromAnyApiLinkedIn(input));
    }
  });

  it("normalizes Instagram reels identically to the app's normalizer", async () => {
    const script = await loadScript();
    const inputs: unknown[] = [
      JSON.parse(fixture("anyapi.instagram.user_reels.json")),
      ...GARBAGE,
      {
        output: {
          data: {
            reels: [
              { id: "1", caption: "no shortcode", createdUtc: 1795474130 },
              { id: "2", shortcode: "B", caption: "#only #tags", createdUtc: 1795474130 },
              { id: "3", shortcode: "C", caption: "x".repeat(900), username: "its.alantai" },
              { id: "4", shortcode: "D", caption: "someone else's", username: "stranger" },
              {
                id: "5",
                shortcode: "E",
                caption: "collab",
                username: "stranger",
                coauthors: [{ username: "ITS.alantai" }],
                media: [{ type: "video", url: "https://x.cdninstagram.com/p.jpg", width: 0 }],
              },
            ],
          },
        },
      },
    ];

    for (const input of inputs) {
      for (const handle of ["its.alantai", undefined]) {
        const viaScript = script
          .fromAnyApiInstagramReels(input, handle)
          .map((item) => MediaItemSchema.parse(JSON.parse(JSON.stringify(item))));
        expect(viaScript).toEqual(fromAnyApiInstagramReels(input, handle));
      }
    }
  });

  it("normalizes Goodreads shelves identically to the app's normalizer", async () => {
    const script = await loadScript();
    const inputs: [string, "read" | "currently-reading"][] = [
      [fixture("goodreads.rss.xml"), "read"],
      [fixture("goodreads-reading.rss.xml"), "currently-reading"],
      [
        `<?xml version="1.0"?>
          <rss><channel>
            <item>
              <title>Edge Cases</title>
              <link>https://www.goodreads.com/review/show/3</link>
              <user_rating>0</user_rating>
              <user_read_at></user_read_at>
              <book_published>-380</book_published>
              <user_review><![CDATA[kept &amp; counted<br/>${"x".repeat(900)}]]></user_review>
            </item>
            <item><author_name>no title at all</author_name></item>
          </channel></rss>`,
        "read",
      ],
      [NOPHOTO_XML, "read"],
    ];

    for (const [xml, shelf] of inputs) {
      const viaScript = script
        .fromGoodreadsRss(xml, shelf)
        .map((item) => MediaItemSchema.parse(JSON.parse(JSON.stringify(item))));
      expect(viaScript).toEqual(fromGoodreadsRss(xml, shelf));
    }
  });
});

describe("fromAnyApiInstagramReels", () => {
  // A real `POST /v1/run/instagram.user_reels` body for @its.alantai, with
  // avatar and video URLs dropped and poster signatures shortened.
  const captured: unknown = JSON.parse(fixture("anyapi.instagram.user_reels.json"));
  const items = fromAnyApiInstagramReels(captured, "its.alantai");

  it("turns every reel into a dated video plate linking to the reel", () => {
    expect(items).toHaveLength(4);
    for (const item of items) {
      expect(item.source).toBe("instagram");
      expect(item.kind).toBe("video");
      expect(item.id).toMatch(/^instagram:\d+$/);
      expect(item.url).toMatch(/^https:\/\/www\.instagram\.com\/reel\/[\w-]+\/$/);
      expect(item.author).toBe("@its.alantai");
      expect(item.publishedAt).toMatch(/^2026-/);
      expect(item.image?.src).toMatch(/cdninstagram\.com/);
      expect(item.image?.width).toBe(360);
    }
  });

  it("drops the trailing hashtag block but keeps the words", () => {
    const goose = items.find((item) => item.id === "instagram:4043776157067822124");
    expect(goose?.title).toBe(
      "i built a whole northwestern simulator just to lose a…",
    );
    expect(goose?.excerpt).toBe("fight to a goose");
    const krill = items.find((item) => item.id === "instagram:4037049418678465790");
    expect(krill?.title).toBe("one in a krillion and still not enough 🦐");
  });

  it("titles a tag-only reel and skips reels another account posted", () => {
    const parsed = fromAnyApiInstagramReels(
      {
        output: {
          data: {
            reels: [
              { id: "1", shortcode: "A", caption: "#fyp", username: "its.alantai" },
              { id: "2", shortcode: "B", caption: "not mine", username: "stranger" },
            ],
          },
        },
      },
      "its.alantai",
    );
    expect(parsed.map((item) => [item.id, item.title])).toEqual([["instagram:1", "Reel"]]);
  });

  it("returns [] for garbage", () => {
    for (const bad of GARBAGE) expect(fromAnyApiInstagramReels(bad)).toEqual([]);
  });
});

describe("thumbFileName", () => {
  it("names an Instagram poster by its path, whatever edge host and signature it came with", async () => {
    const { thumbFileName } = await loadScript();
    const a = thumbFileName("https://scontent-ams2-1.cdninstagram.com/v/t51/p_n.jpg?oh=1&oe=2");
    const b = thumbFileName("https://scontent-ams4-1.cdninstagram.com/v/t51/p_n.jpg?oh=3&oe=4");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{12}\.jpg$/);
  });

  it("still tells other hosts' URLs apart by their query", async () => {
    const { thumbFileName } = await loadScript();
    expect(thumbFileName("https://a.ltrbxd.com/p.jpg?v=1")).not.toBe(
      thumbFileName("https://a.ltrbxd.com/p.jpg?v=2"),
    );
  });
});

describe("fromAnyApiLinkedIn", () => {
  // A real `POST /v1/run/linkedin.profile_posts_full` body, trimmed to six
  // posts and scrubbed of the author's internal member URN.
  const captured: unknown = JSON.parse(
    fixture("anyapi.linkedin.profile_posts.json"),
  );
  const items = fromAnyApiLinkedIn(captured);
  const raw = (
    captured as { output: { data: { items: Record<string, never>[] } } }
  ).output.data.items;
  const byId = (id: string) => items.find((item) => item.id === `linkedin:${id}`);

  const post = (fields: Record<string, unknown>) => ({
    output: { found: true, data: { items: [fields] } },
  });

  it("normalizes the captured profile into schema-valid posts", () => {
    expect(items).toHaveLength(6);
    for (const item of items) {
      expect(item.source).toBe("linkedin");
      expect(item.kind).toBe("post");
      expect(item.id).toMatch(/^linkedin:\d+$/);
      expect(MediaItemSchema.safeParse(item).success).toBe(true);
      expect(item.title.length).toBeLessThanOrEqual(200);
      expect(item.excerpt?.length ?? 0).toBeLessThanOrEqual(500);
      expect(item.url).toMatch(/^https:\/\/www\.linkedin\.com\/posts\//);
    }
  });

  it("takes the byline from the author block", () => {
    for (const item of items) expect(item.author).toBe("Alan Tai");
  });

  it("reads createdUtc epoch seconds into an ISO date", () => {
    expect(byId("7494588276977074176")).toMatchObject({
      publishedAt: "2026-08-16T02:58:07.000Z",
    });
    for (const item of items) {
      expect(item.publishedAt).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/);
    }
  });

  it("never prints the quoted author's copy as our own", () => {
    // A quote post carries both our commentary (`text`) and the post being
    // quoted (`repostText`). Only the first is ours to publish.
    const quoted = raw.find((entry) => entry.repostText) as unknown as {
      id: string;
      text: string;
      repostText: string;
    };
    expect(quoted?.repostText?.length).toBeGreaterThan(0);
    const item = byId(quoted.id);
    const copy = `${item?.title ?? ""}${item?.excerpt ?? ""}`;
    expect(copy).not.toContain(quoted.repostText.slice(0, 40));
    expect(quoted.text.startsWith(item?.title.replace(/…$/, "") ?? "")).toBe(true);
  });

  it("drops a bare repost, which carries no copy of its own", () => {
    expect(
      fromAnyApiLinkedIn(
        post({
          id: "1",
          url: "https://www.linkedin.com/posts/alan-tai-nu_x-activity-1-aa",
          repostText: "somebody else's entire post",
          repostAuthorName: "Someone Else",
          createdUtc: 1781138598,
        }),
      ),
    ).toEqual([]);
  });

  it("mirrors an attached image with its real dimensions", () => {
    expect(byId("7470636748868603905")?.image).toMatchObject({
      src: expect.stringContaining("media.licdn.com"),
      width: 954,
      height: 1696,
    });
    expect(byId("7470636748868603905")?.image?.alt.length).toBeGreaterThan(0);
  });

  it("falls back to the video poster when a post has no still", () => {
    // This post is a video: `images` is empty but `videoThumbnail` is not, and
    // without the fallback the plate would render blank.
    const video = byId("7492994105518718977");
    expect(video?.image?.src).toContain("videocover");
    expect(video?.image?.width).toBeUndefined();
  });

  it("leaves image unset when the post has neither", () => {
    expect(byId("7473517334754713600")?.image).toBeUndefined();
  });

  it("splits a long post and caps the excerpt at 500", () => {
    // The captured deck runs to 1112 characters.
    const longest = items.reduce((a, b) =>
      (b.excerpt?.length ?? 0) > (a.excerpt?.length ?? 0) ? b : a,
    );
    expect(longest.excerpt?.length).toBe(500);
    expect(longest.excerpt?.endsWith("…")).toBe(true);
    expect(longest.excerpt?.startsWith(longest.title.replace(/…$/, ""))).toBe(
      false,
    );
  });

  it("folds newlines so a multi-paragraph post reads as one line", () => {
    const [item] = fromAnyApiLinkedIn(
      post({
        id: "2",
        url: "https://www.linkedin.com/posts/alan-tai-nu_x-activity-2-aa",
        text: "First line.\n\nSecond line &amp; third.",
        createdUtc: 1781138598,
      }),
    );
    expect(item?.title).toBe("First line. Second line & third.");
  });

  it("returns [] on garbage, an error body, or a changed shape", () => {
    for (const bad of GARBAGE) expect(fromAnyApiLinkedIn(bad)).toEqual([]);
    expect(fromAnyApiLinkedIn({ output: { data: { items: [] } } })).toEqual([]);
  });

  it("drops one bad record without killing the batch", () => {
    const good = (n: number) => ({
      id: `770000000000000000${n}`,
      url: `https://www.linkedin.com/posts/alan-tai-nu_x-activity-770000000000000000${n}-aa`,
      text: `a perfectly fine post ${n}`,
      createdUtc: 1781138598,
    });
    const parsed = fromAnyApiLinkedIn({
      output: {
        found: true,
        data: {
          items: [
            good(1),
            { id: "2", url: "https://www.linkedin.com/posts/x" }, // no text
            { text: "no id at all" },
            null,
            "not an object",
            { id: "3", text: "   ", createdUtc: 1781138598 },
            good(2),
          ],
        },
      },
    });
    expect(parsed).toHaveLength(2);
    expect(parsed.map((item) => item.title)).toEqual([
      "a perfectly fine post 1",
      "a perfectly fine post 2",
    ]);
  });

  it("accepts a bare output as well as the full response envelope", () => {
    expect(
      fromAnyApiLinkedIn((captured as { output: unknown }).output),
    ).toEqual(items);
  });
});

describe("anyapiDue", () => {
  // The paid lanes refresh twice a week rather than on all 12 daily cycles.
  const at = (y: number, m: number, d: number, h: number) =>
    new Date(Date.UTC(y, m, d, h, 17));

  it("comes due on exactly two of the week's 84 cron cycles", async () => {
    const { anyapiDue } = await loadScript();
    const fired: string[] = [];
    // 2026-08-16 is a Sunday; walk a full week of the `17 */2 * * *` cron.
    for (let day = 0; day < 7; day += 1) {
      for (let hour = 0; hour < 24; hour += 2) {
        const when = at(2026, 7, 16 + day, hour);
        if (anyapiDue({}, when)) {
          fired.push(`${when.getUTCDay()}@${when.getUTCHours()}`);
        }
      }
    }
    expect(fired).toEqual(["1@6", "4@6"]); // Monday and Thursday, 06:17 UTC
  });

  it("only fires on an hour the cron actually runs", async () => {
    const { anyapiDue } = await loadScript();
    // The cron fires on even hours; an odd refresh hour would never come due.
    expect(anyapiDue({}, at(2026, 7, 17, 7))).toBe(false);
    expect(anyapiDue({}, at(2026, 7, 17, 6))).toBe(true);
  });

  it("ANYAPI_ALWAYS=1 forces a fetch for a manual run", async () => {
    const { anyapiDue } = await loadScript();
    expect(anyapiDue({ ANYAPI_ALWAYS: "1" }, at(2026, 7, 16, 3))).toBe(true);
    expect(anyapiDue({ ANYAPI_ALWAYS: "0" }, at(2026, 7, 16, 3))).toBe(false);
  });
});

describe("snapshotUnchanged", () => {
  // Twelve cycles a day find the same films eleven times; the snapshot must
  // only be rewritten — and published, and deployed — when the items moved.
  const film = {
    id: "letterboxd:1",
    source: "letterboxd",
    kind: "film",
    title: "Past Lives",
    year: 2023,
    image: { src: "/media/thumbs/abc.jpg", alt: "Poster for Past Lives" },
  };

  it("treats identical item lists as unchanged whatever generatedAt says", async () => {
    const { snapshotUnchanged } = await loadScript();
    const previous = JSON.parse(
      JSON.stringify({ items: [film], generatedAt: "2026-08-01T00:00:00.000Z" }),
    ) as { items: unknown[] };
    expect(snapshotUnchanged(previous.items, [film])).toBe(true);
    expect(snapshotUnchanged([], [])).toBe(true);
  });

  it("ignores key order and undefined fields, which a normalizer leaves behind", async () => {
    const { snapshotUnchanged } = await loadScript();
    // A freshly normalized item carries `excerpt: undefined`; the one read
    // back from disk never had the key at all. JSON.stringify agrees they
    // are the same item, and so must the guard.
    const fresh = { ...film, excerpt: undefined, year: 2023, kind: "film" };
    const { image, ...rest } = film;
    const reordered = { image, ...rest };
    expect(snapshotUnchanged([film], [fresh])).toBe(true);
    expect(snapshotUnchanged([film], [reordered])).toBe(true);
  });

  it("notices any real difference: a field, an item, or the order", async () => {
    const { snapshotUnchanged } = await loadScript();
    const rewatch = { ...film, isRewatch: true };
    const second = { ...film, id: "letterboxd:2", title: "Perfect Days" };
    expect(snapshotUnchanged([film], [rewatch])).toBe(false);
    expect(snapshotUnchanged([film], [film, second])).toBe(false);
    expect(snapshotUnchanged([film, second], [film])).toBe(false);
    expect(snapshotUnchanged([film, second], [second, film])).toBe(false);
    expect(
      snapshotUnchanged(
        [film],
        [{ ...film, image: { ...film.image, src: "/media/thumbs/def.jpg" } }],
      ),
    ).toBe(false);
  });
});

describe("media store", () => {
  it("mergeMedia lets the seed win on id collisions", () => {
    const seed = [
      makeItem({
        id: "a",
        title: "seed a",
        publishedAt: "2026-01-02T00:00:00.000Z",
      }),
      makeItem({ id: "b", title: "seed b" }),
    ];
    const live = [
      makeItem({
        id: "a",
        title: "live a",
        publishedAt: "2026-05-01T00:00:00.000Z",
      }),
      makeItem({
        id: "c",
        title: "live c",
        publishedAt: "2026-03-01T00:00:00.000Z",
      }),
    ];
    const merged = mergeMedia(seed, live);
    expect(merged.find((item) => item.id === "a")?.title).toBe("seed a");
    expect(merged).toHaveLength(3);
  });

  it("mergeMedia sorts publishedAt desc with undefined dates sinking", () => {
    const seed = [
      makeItem({
        id: "a",
        title: "seed a",
        publishedAt: "2026-01-02T00:00:00.000Z",
      }),
      makeItem({ id: "b", title: "seed b" }),
    ];
    const live = [
      makeItem({
        id: "c",
        title: "live c",
        publishedAt: "2026-03-01T00:00:00.000Z",
      }),
    ];
    expect(mergeMedia(seed, live).map((item) => item.id)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });

  it("loadMedia returns the full verified seed, valid and sorted", () => {
    const items = loadMedia();
    expect(items.length).toBeGreaterThanOrEqual(MEDIA_SEED.length);
    for (const seeded of MEDIA_SEED) {
      expect(items.some((item) => item.id === seeded.id)).toBe(true);
    }
    for (const item of items) {
      expect(MediaItemSchema.safeParse(item).success).toBe(true);
    }
    const dates = items
      .map((item) => item.publishedAt)
      .filter((date): date is string => date !== undefined);
    expect(dates).toEqual([...dates].sort().reverse());
    const firstUndefined = items.findIndex(
      (item) => item.publishedAt === undefined,
    );
    if (firstUndefined !== -1) {
      for (const item of items.slice(firstUndefined)) {
        expect(item.publishedAt).toBeUndefined();
      }
    }
  });
});

describe("carriedUnconfigured", () => {
  // A keyless laptop registers no X or LinkedIn feed at all; their posts must
  // ride through the refresh untouched rather than vanish with their thumbs.
  const post = { id: "x:1", source: "x", kind: "post", title: "A post" };
  const film = { id: "letterboxd:1", source: "letterboxd", kind: "film", title: "Past Lives" };

  it("keeps every previous item whose source has no feed this run", async () => {
    const { carriedUnconfigured } = await loadScript();
    expect(carriedUnconfigured([post, film], ["letterboxd", "goodreads"])).toEqual([post]);
  });

  it("carries nothing when every source is configured, and skips malformed items", async () => {
    const { carriedUnconfigured } = await loadScript();
    expect(carriedUnconfigured([post, film], ["letterboxd", "x"])).toEqual([]);
    expect(carriedUnconfigured([null, { id: "?" }, post], ["x"])).toEqual([]);
  });
});

describe("isRssDocument / assertRssBody", () => {
  // The goodreads lane is two shelf fetches flattened into one result. A
  // shelf that answers 200 with a page that is not a feed parses to nothing,
  // and flattened into the other shelf that would pass the per-feed "0 items"
  // guard — so each body has to prove it is a feed before it counts.
  const EMPTY_SHELF = `<?xml version="1.0"?>
    <rss version="2.0"><channel>
      <title>Alan's bookshelf: currently-reading</title>
      <link>https://www.goodreads.com/review/list_rss/1?shelf=currently-reading</link>
    </channel></rss>`;
  const INTERSTITIAL = `<!DOCTYPE html>
    <html><head><title>Goodreads</title><meta charset="utf-8"></head>
    <body><p>Please wait while we verify your browser.</p></body></html>`;

  it("accepts a real feed and a well-formed shelf with nothing on it", async () => {
    const { isRssDocument, assertRssBody } = await loadScript();
    expect(isRssDocument(fixture("goodreads.rss.xml"))).toBe(true);
    expect(isRssDocument(fixture("goodreads-reading.rss.xml"))).toBe(true);
    expect(isRssDocument(fixture("letterboxd.rss.xml"))).toBe(true);
    expect(isRssDocument(EMPTY_SHELF)).toBe(true);
    expect(assertRssBody(EMPTY_SHELF, "goodreads/currently-reading")).toBe(
      EMPTY_SHELF,
    );
  });

  it("rejects an HTML page, JSON, an empty body, and xml with no channel", async () => {
    const { isRssDocument, assertRssBody } = await loadScript();
    for (const body of [
      INTERSTITIAL,
      "<html><body>404</body></html>",
      '{"error":"rate limited"}',
      "",
      "<rss></rss>",
      "<feed><entry/></feed>",
      null,
      undefined,
    ]) {
      expect(isRssDocument(body)).toBe(false);
    }
    expect(() => assertRssBody(INTERSTITIAL, "goodreads/read")).toThrow(
      /goodreads\/read: body is not an RSS document/,
    );
  });
});

describe("numeric character references", () => {
  // Letterboxd spells an apostrophe as &#039; in both <title> and
  // <letterboxd:filmTitle>; the plate must print the apostrophe, not the code.
  const xml = `<?xml version="1.0"?>
    <rss><channel>
      <item>
        <title>Good Luck, Have Fun, Don&#039;t Die, 2025 - ★★★</title>
        <link>https://letterboxd.com/alantai/film/good-luck-have-fun-dont-die/</link>
        <guid>letterboxd-watch-1</guid>
        <letterboxd:filmTitle>Good Luck, Have Fun, Don&#039;t Die</letterboxd:filmTitle>
        <letterboxd:filmYear>2025</letterboxd:filmYear>
      </item>
    </channel></rss>`;

  it("decodes them in the app normalizer", () => {
    const [film] = fromLetterboxdRss(xml);
    expect(film?.title).toBe("Good Luck, Have Fun, Don't Die");
    expect(film?.image).toBeUndefined();
  });

  it("decodes them identically in the cron script", async () => {
    const script = await loadScript();
    const [film] = script.fromLetterboxdRss(xml) as Array<{ title: string }>;
    expect(film?.title).toBe("Good Luck, Have Fun, Don't Die");
  });
});
