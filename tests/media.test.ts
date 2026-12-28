import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { MEDIA_SEED } from "@/lib/media/seed";
import { loadMedia, mergeMedia } from "@/lib/media/store";
import { MediaItemSchema, type MediaItem } from "@/lib/media/types";

const fixture = (name: string): string =>
  readFileSync(join(process.cwd(), "tests", "fixtures", name), "utf8");

/**
 * The parts of the cron script, imported on disk. jsdom serves import.meta.url
 * over http:, which the ESM loader refuses, so reach them through the
 * filesystem.
 */
const lib = (name: string): Promise<unknown> =>
  import(
    /* @vite-ignore */
    pathToFileURL(join(process.cwd(), "scripts", "lib", name)).href
  );

const { anyapiDue } = (await lib("paid-lanes.mjs")) as {
  anyapiDue: (
    env: Record<string, string>,
    lastAttempt?: unknown,
    now?: Date,
  ) => boolean;
};
const { snapshotUnchanged, carriedUnconfigured } = (await lib("snapshot.mjs")) as {
  snapshotUnchanged: (previous: unknown[], next: unknown[]) => boolean;
  carriedUnconfigured: (previous: unknown[], feedNames: string[]) => unknown[];
};

type Read<Body> = (body: Body, handle?: string) => unknown[];
const feeds = (await lib("feeds.mjs")) as Record<
  "fromLetterboxdRss" | "fromSubstackRss",
  Read<string>
> &
  Record<"fromXApi" | "fromAnyApiX" | "fromAnyApiLinkedIn", Read<unknown>>;

/** What the site prints of a feed: written to the snapshot as JSON, then read
    back through the app's own schema. */
const published =
  <Body>(read: Read<Body>) =>
  (body: Body, handle?: string): MediaItem[] =>
    (JSON.parse(JSON.stringify(read(body, handle))) as unknown[]).map((item) =>
      MediaItemSchema.parse(item),
    );
const fromLetterboxdRss = published(feeds.fromLetterboxdRss);
const fromSubstackRss = published(feeds.fromSubstackRss);
const fromXApi = published(feeds.fromXApi);
const fromAnyApiX = published(feeds.fromAnyApiX);
const fromAnyApiLinkedIn = published(feeds.fromAnyApiLinkedIn);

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

  it("refuses malformed xml, which counts as a failed feed", () => {
    expect(() => fromSubstackRss("<<<")).toThrow();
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

describe("entities in a post", () => {
  it("decodes each one once, so markup someone wrote about stays text", () => {
    const body = {
      output: {
        data: {
          tweets: [
            { id: "1", text: "use &amp;lt;main&amp;gt; &amp; &lt;nav&gt;", createdUtc: 1787071196 },
          ],
        },
      },
    };
    expect(fromAnyApiX(body, "alan_tai1")[0]?.title).toBe("use &lt;main&gt; & <nav>");
  });

  const titleOf = (text: string) =>
    fromAnyApiX(
      { output: { data: { tweets: [{ id: "1", text, createdUtc: 1787071196 }] } } },
      "alan_tai1",
    )[0]?.title;

  it("decodes every kind, by name or by number", () => {
    expect(titleOf("caf&eacute;&nbsp;&hellip; it&#8217;s &#x1F4DA; &ldquo;ok&rdquo;")).toBe(
      "café … it’s 📚 “ok”",
    );
  });

  it("leaves an address and a bare ampersand as they were typed", () => {
    const text = "AT&T https://example.com/?a=1&copy=2&lt=3";
    expect(titleOf(text)).toBe(text);
  });

  it("prints no broken letter for a number that is not one", () => {
    expect(titleOf("a &#xD83D; b &#0; c")).toBe("a \ufffd b \ufffd c");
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
  // How that holds up against the runs GitHub really delivers, and what main()
  // spends, is in refreshCadence.test.ts.
  const at = (y: number, m: number, d: number, h: number) =>
    new Date(Date.UTC(y, m, d, h, 17));

  it("comes due on two of the week's 84 cron cycles when all of them run", () => {
    const fired: string[] = [];
    let last: string | undefined = at(2026, 7, 13, 6).toISOString();
    // 2026-08-16 is a Sunday; walk a full week of the `17 */2 * * *` cron.
    for (let day = 0; day < 7; day += 1) {
      for (let hour = 0; hour < 24; hour += 2) {
        const when = at(2026, 7, 16 + day, hour);
        if (anyapiDue({}, last, when)) {
          fired.push(`${when.getUTCDay()}@${when.getUTCHours()}`);
          last = when.toISOString();
        }
      }
    }
    expect(fired).toEqual(["1@6", "4@6"]); // Monday and Thursday, 06:17 UTC
  });

  it("ANYAPI_ALWAYS=1 forces a fetch for a manual run", () => {
    const now = at(2026, 7, 16, 3);
    const last = at(2026, 7, 16, 1).toISOString();
    expect(anyapiDue({ ANYAPI_ALWAYS: "1" }, last, now)).toBe(true);
    expect(anyapiDue({ ANYAPI_ALWAYS: "0" }, last, now)).toBe(false);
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

  it("treats identical item lists as unchanged whatever generatedAt says", () => {
    const previous = JSON.parse(
      JSON.stringify({ items: [film], generatedAt: "2026-08-01T00:00:00.000Z" }),
    ) as { items: unknown[] };
    expect(snapshotUnchanged(previous.items, [film])).toBe(true);
    expect(snapshotUnchanged([], [])).toBe(true);
  });

  it("ignores key order and undefined fields, which a normalizer leaves behind", () => {
    // A freshly normalized item carries `excerpt: undefined`; the one read
    // back from disk never had the key at all. JSON.stringify agrees they
    // are the same item, and so must the guard.
    const fresh = { ...film, excerpt: undefined, year: 2023, kind: "film" };
    const { image, ...rest } = film;
    const reordered = { image, ...rest };
    expect(snapshotUnchanged([film], [fresh])).toBe(true);
    expect(snapshotUnchanged([film], [reordered])).toBe(true);
  });

  it("notices any real difference: a field, an item, or the order", () => {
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

  it("mergeMedia shows a hand-entered book as its shelf has it now", () => {
    const entered = makeItem({
      id: "goodreads:1",
      title: "a book",
      source: "goodreads",
      kind: "book",
      isReading: true,
    });
    const shelved = makeItem({
      id: "goodreads:1",
      title: "a book",
      source: "goodreads",
      kind: "book",
      rating: 4,
      excerpt: "finished it on the train",
    });
    expect(mergeMedia([entered], [shelved])).toEqual([shelved]);
    expect(mergeMedia([entered], [])).toEqual([entered]);
  });

  it("mergeMedia shows this site's copy of a hand-entered picture", () => {
    const picture = (src: string) => ({ src, alt: "Thumbnail", width: 480, height: 360 });
    const entered = makeItem({ id: "v", title: "as entered", image: picture("https://i.test/v.jpg") });
    const mirrored = makeItem({
      id: "v",
      title: "as published",
      image: { src: "/media/thumbs/0123456789ab.jpg", alt: "an older text" },
    });
    expect(mergeMedia([entered], [mirrored])).toEqual([
      { ...entered, image: picture("/media/thumbs/0123456789ab.jpg") },
    ]);
    // Not copied yet, or the entry already has a file of its own.
    expect(mergeMedia([entered], [entered])).toEqual([entered]);
    const own = { ...entered, image: picture("/images/v.jpg") };
    expect(mergeMedia([own], [mirrored])).toEqual([own]);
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

  it("keeps every previous item whose source has no feed this run", () => {
    expect(carriedUnconfigured([post, film], ["letterboxd", "goodreads"])).toEqual([post]);
  });

  it("carries nothing when every source is configured, and skips malformed items", () => {
    expect(carriedUnconfigured([post, film], ["letterboxd", "x"])).toEqual([]);
    expect(carriedUnconfigured([null, { id: "?" }, post], ["x"])).toEqual([]);
  });
});

describe("the title of a post", () => {
  const read = (text: string) => {
    const body = { data: { tweets: [{ id: "1", text, url: "https://x.com/alan_tai1/status/1" }] } };
    const [post] = feeds.fromAnyApiX(body) as { title: string; excerpt?: string }[];
    return post;
  };
  const bold = (text: string) =>
    text.replace(/[a-z]/g, (letter) => String.fromCodePoint(0x1d5ee + letter.charCodeAt(0) - 97));

  it("is cut at the same word in pasted bold letters as in plain ones", () => {
    const plain = "we built a tiny printer that writes a letter to the person who opens it";
    const cut = "we built a tiny printer that writes a letter to the person…";
    expect(read(plain)).toMatchObject({ title: cut, excerpt: "who opens it" });
    expect(read(bold(plain))).toMatchObject({ title: bold(cut), excerpt: bold("who opens it") });
  });

  it("stays whole at sixty letters, whatever they are", () => {
    for (const letter of ["a", bold("a"), "🏆"]) {
      expect(read(letter.repeat(60))).toEqual(expect.objectContaining({ title: letter.repeat(60) }));
      expect(read(letter.repeat(61))?.title).toBe(`${letter.repeat(59)}…`);
    }
  });

  it("never ends inside a letter, nor grows past what the site takes", () => {
    const family = "👨‍👩‍👧‍👦";
    for (const letter of ["🏆", family, "e\u0301", "🇨🇦"]) {
      for (const lead of ["", "a", "ab"]) {
        const post = read(lead + letter.repeat(400));
        const title = post?.title ?? "";
        expect(title.length).toBeLessThanOrEqual(200);
        const shown = title.slice(lead.length, -1);
        expect(shown).toBe(letter.repeat(shown.length / letter.length));
        expect(MediaItemSchema.safeParse(post).success).toBe(true);
      }
    }
  });

  it("leaves no half letter at the end of the excerpt", () => {
    for (const lead of ["", "a"]) {
      const { excerpt = "" } = read(`${"word ".repeat(12)}${lead}${"🏆".repeat(600)}`) ?? {};
      expect(excerpt.length).toBeGreaterThan(490);
      expect(excerpt).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
    }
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

  it("decodes them", () => {
    const [film] = fromLetterboxdRss(xml);
    expect(film?.title).toBe("Good Luck, Have Fun, Don't Die");
    expect(film?.image).toBeUndefined();
  });
});
