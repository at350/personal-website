// What each feed sends, read into the items the library prints. The feeds are
// strangers' text: a field is copied as written or left out, never invented,
// and an item the app would refuse is dropped without losing the others. A body
// that cannot be read at all may throw, which counts as a failed feed and
// leaves the items published before in place (scripts/refresh-media.mjs).

import { XMLParser } from "fast-xml-parser";
import { decodeEntities, stripHtml, truncate } from "./text.mjs";

export const asRecord = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : undefined;

const toArray = (value) =>
  value === undefined || value === null
    ? []
    : Array.isArray(value)
      ? value
      : [value];

function textOf(value) {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  const record = asRecord(value);
  if (record && "#text" in record) return textOf(record["#text"]);
  return undefined;
}

function numOf(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : undefined;
  }
  const text = textOf(value);
  if (text === undefined) return undefined;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isoDate(value) {
  const text = textOf(value);
  if (!text) return undefined;
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

function firstImgSrc(html) {
  if (!html) return undefined;
  const match = /<img[^<>]*\ssrc=["']([^"']+)["']/i.exec(html);
  return match?.[1];
}

/** The most letters a post's title has, and the most a title may be long. */
const TITLE_LETTERS = 60;
const TITLE_MAX = 200;

/** One entry for each letter a reader sees. A pasted bold letter is two units
    of a string's length and a family emoji eleven, so a cut made by length
    comes too early, or falls inside one and prints as "\ufffd". */
const lettersOf = (text) =>
  Array.from(new Intl.Segmenter("en").segment(text), ({ segment }) => segment);

function splitPostCopy(text) {
  // As far as a title can reach, and one letter more.
  const letters = lettersOf(text.slice(0, TITLE_READ)).slice(0, TITLE_LETTERS + 1);
  if (letters.length <= TITLE_LETTERS && text.length <= TITLE_MAX) return { title: text };
  // Room for the "…".
  letters.length = Math.min(letters.length, TITLE_LETTERS - 1);
  while (letters.join("").length >= TITLE_MAX) letters.pop();
  const wordBreak = letters.lastIndexOf(" ");
  const start = letters.slice(0, wordBreak >= 30 ? wordBreak : undefined).join("");
  const remainder = text.slice(start.length).trimStart();
  return {
    title: `${start.trimEnd()}…`,
    excerpt: remainder ? truncate(remainder, 500) : undefined,
  };
}

// AnyAPI timestamps a post as a UTC epoch in *seconds*; isoDate cannot read
// that (`new Date("1787071196")` is not a date), so it needs its own
// converter or every post silently loses publishedAt.
function epochSecondsToIso(value) {
  const seconds = typeof value === "number" ? value : Number(textOf(value));
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

const X_STATUS_URL =
  /^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/\d+/i;

function handleFromStatusUrl(url) {
  return url ? X_STATUS_URL.exec(url)?.[1] : undefined;
}

/* The patterns below that look back from the end of a text take time by the
   square of its length. Nothing real is this long, and nothing this long prints. */
const TITLE_READ = 400;
const POST_READ = 25_000;

// X — and only X — appends a t.co shortlink for any attached photo, video, or
// quoted post; it is furniture, not copy. Applied at the X call site, never to
// LinkedIn copy, where a trailing shortlink is something the author typed.
const TRAILING_TCO = /(?:\s*https?:\/\/t\.co\/[A-Za-z0-9]+)+\s*$/i;

// A repost is someone else's words under our byline.
const RETWEET_PREFIX = /^RT @[A-Za-z0-9_]{1,15}:/;

function postText(raw) {
  return decodeEntities(raw).replace(/\s+/g, " ").trim();
}

// Only pass dimensions the schema will actually accept.
function isPositiveInt(value) {
  return value !== undefined && Number.isInteger(value) && value > 0;
}

// First usable still from a post: an attached image, else a video poster. It
// carries only the dimensions the schema will accept.
function postImage(images, videoThumbnail, title) {
  const first = asRecord(toArray(images)[0]);
  const src = textOf(first?.url) ?? textOf(videoThumbnail);
  if (!src) return undefined;
  const width = numOf(first?.width);
  const height = numOf(first?.height);
  return {
    src,
    alt: truncate(`Image from the post “${title}”`, 240),
    width: isPositiveInt(width) ? width : undefined,
    height: isPositiveInt(height) ? height : undefined,
  };
}

// htmlEntities: letterboxd writes apostrophes as numeric character
// references (`Don&#039;t`), which only decode under this option.
const rssParser = () =>
  new XMLParser({ ignoreAttributes: false, htmlEntities: true });

function rssItems(xml) {
  const doc = asRecord(rssParser().parse(xml));
  const channel = asRecord(asRecord(doc?.rss)?.channel);
  return toArray(channel?.item).flatMap((entry) => {
    const record = asRecord(entry);
    return record ? [record] : [];
  });
}

const isText = (value, max) =>
  typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
const isWithin = (value, min, max) => value >= min && value <= max;

function isLink(value) {
  if (!isText(value, 2_048)) return false;
  if (value.startsWith("/") && !value.startsWith("//")) return true;
  return URL.canParse(value) && /^https?:$/.test(new URL(value).protocol);
}

/**
 * Whether the app will take the item: the limits of MediaItemSchema
 * (src/lib/media/types.ts) for every field a feed fills. The app drops what
 * breaks them on load, so an item let through here would count as a good
 * answer, take the place of the ones published before, and then not print.
 */
export const isUsable = (item) =>
  isText(item.id, 180) &&
  isText(item.title, 200) &&
  (item.url === undefined || isLink(item.url)) &&
  (item.author === undefined || isText(item.author, 120)) &&
  (item.rating === undefined || isWithin(item.rating, 0, 5)) &&
  (item.year === undefined ||
    (Number.isInteger(item.year) && isWithin(item.year, 1888, 2200))) &&
  (item.image === undefined ||
    (isLink(item.image.src) &&
      isText(item.image.alt, 240) &&
      isWithin(item.image.width ?? 1, 1, 20_000) &&
      isWithin(item.image.height ?? 1, 1, 20_000)));

const LETTERBOXD_DIARY_LINE = /^(?:re)?watched on\b/iu;

// Letterboxd packs the poster and a "Watched on <date>." line into every
// entry's description; a review adds the member's own copy beside them, and
// only that copy is kept.
function letterboxdReview(html) {
  if (!html) return undefined;
  const copy = html
    .replace(/<img[^<>]*>/gi, " ")
    .split(/<\/p\s*>/i)
    .map((chunk) => stripHtml(chunk))
    .filter((text) => text.length > 0 && !LETTERBOXD_DIARY_LINE.test(text))
    .join(" ")
    .trim();
  return copy ? truncate(copy, 280) : undefined;
}

const LETTERBOXD_TITLE =
  /^(?<title>.+?)(?:,\s*(?<year>\d{4}))?(?:\s*-\s*(?<stars>[★½]+))?\s*$/u;

function starsToRating(stars) {
  if (!stars) return undefined;
  let rating = 0;
  for (const glyph of stars) {
    if (glyph === "★") rating += 1;
    if (glyph === "½") rating += 0.5;
  }
  return rating > 0 ? rating : undefined;
}

export function fromLetterboxdRss(xml) {
  return rssItems(xml)
    .map((item) => {
      const groups = LETTERBOXD_TITLE.exec((textOf(item.title) ?? "").slice(0, TITLE_READ))?.groups;
      const title =
        textOf(item["letterboxd:filmTitle"]) ??
        groups?.title?.trim() ??
        textOf(item.title) ??
        "";
      const link = textOf(item.link);
      const description = textOf(item.description);
      const poster = firstImgSrc(description);
      // Undefined keys drop out of JSON.stringify, keeping the snapshot terse.
      const rewatch =
        textOf(item["letterboxd:rewatch"])?.toLowerCase() === "yes" || undefined;
      return {
        id: `letterboxd:${textOf(item.guid) ?? link ?? title}`,
        source: "letterboxd",
        kind: "film",
        title,
        url: link,
        excerpt: letterboxdReview(description),
        publishedAt: isoDate(item.pubDate),
        watchedAt: isoDate(item["letterboxd:watchedDate"]),
        year:
          numOf(item["letterboxd:filmYear"]) ??
          (groups?.year ? Number(groups.year) : undefined),
        rating:
          numOf(item["letterboxd:memberRating"]) ?? starsToRating(groups?.stars),
        isRewatch: rewatch,
        image: poster
          ? { src: poster, alt: `Poster for ${title}` }
          : undefined,
      };
    })
    .filter(isUsable);
}

export function fromSubstackRss(xml) {
  return rssItems(xml)
    .map((item) => {
      const title = textOf(item.title) ?? "";
      const link = textOf(item.link);
      const html = textOf(item.description);
      const enclosure = asRecord(item.enclosure);
      const enclosureType = textOf(enclosure?.["@_type"]);
      const enclosureSrc =
        enclosureType === undefined || enclosureType.startsWith("image/")
          ? textOf(enclosure?.["@_url"])
          : undefined;
      const imageSrc =
        enclosureSrc ?? textOf(asRecord(item["itunes:image"])?.["@_href"]);
      return {
        id: `substack:${textOf(item.guid) ?? link ?? title}`,
        source: "substack",
        kind: "article",
        title,
        url: link,
        excerpt: html ? truncate(stripHtml(html), 280) || undefined : undefined,
        author: textOf(item["dc:creator"]),
        publishedAt: isoDate(item.pubDate),
        image: imageSrc
          ? { src: imageSrc, alt: `Cover image for ${title}` }
          : undefined,
      };
    })
    .filter(isUsable);
}

/** The body of X API v2 `GET /2/users/:id/tweets`. */
export function fromXApi(json) {
  return toArray(asRecord(json)?.data)
    .flatMap((entry) => {
      const record = asRecord(entry);
      const id = textOf(record?.id);
      const text = textOf(record?.text)?.trim();
      if (!record || !id || !text) return [];
      const copy = splitPostCopy(text);
      return [
        {
          id: `x:${id}`,
          source: "x",
          kind: "post",
          ...copy,
          url: `https://x.com/alan_tai1/status/${id}`,
          author: "@alan_tai1",
          publishedAt: isoDate(record.created_at),
        },
      ];
    })
    .filter(isUsable);
}

function anyApiTweets(json) {
  const envelope = asRecord(json);
  const output = asRecord(envelope?.output) ?? envelope;
  return toArray(asRecord(output?.data)?.tweets);
}

/**
 * AnyAPI's `twitter.user_posts` body, whose timeline sits at
 * `output.data.tweets`; a bare `output` is read too. The byline comes from each
 * post's own URL, and `fallbackHandle` covers a post that arrives without one.
 */
export function fromAnyApiX(json, fallbackHandle) {
  return anyApiTweets(json)
    .flatMap((entry) => {
      const record = asRecord(entry);
      const id = textOf(record?.id);
      const raw = textOf(record?.text);
      if (!record || !id || !raw) return [];
      const text = postText(raw.slice(0, POST_READ).replace(TRAILING_TCO, ""));
      // Media-only posts keep no copy once the furniture goes, and a repost
      // is not ours to print under this byline.
      if (!text || RETWEET_PREFIX.test(text)) return [];
      const url = textOf(record.url);
      const handle = handleFromStatusUrl(url) ?? fallbackHandle;
      const copy = splitPostCopy(text);
      return [
        {
          id: `x:${id}`,
          source: "x",
          kind: "post",
          ...copy,
          url:
            url ?? (handle ? `https://x.com/${handle}/status/${id}` : undefined),
          author: handle ? `@${handle}` : undefined,
          publishedAt: epochSecondsToIso(record.createdUtc),
          image: postImage(record.media, undefined, copy.title),
        },
      ];
    })
    .filter(isUsable);
}

/** The item ids in that same body whose media it lists, if only to say that
    there is none. */
export function xPostsWithMediaListed(json) {
  return new Set(
    anyApiTweets(json).flatMap((entry) => {
      const record = asRecord(entry);
      const id = textOf(record?.id);
      return id && Array.isArray(record.media) ? [`x:${id}`] : [];
    }),
  );
}

/** AnyAPI's `linkedin.profile_posts_full` body: posts at `output.data.items`. */
export function fromAnyApiLinkedIn(json) {
  const envelope = asRecord(json);
  const output = asRecord(envelope?.output) ?? envelope;
  return toArray(asRecord(output?.data)?.items)
    .flatMap((entry) => {
      const record = asRecord(entry);
      const id = textOf(record?.id);
      const raw = textOf(record?.text);
      // A bare repost carries no copy of its own, only the quoted author's —
      // which is never ours to print. Read `text`, never `repostText`.
      if (!record || !id || !raw) return [];
      const text = postText(raw);
      if (!text) return [];
      const author = asRecord(record.author);
      const copy = splitPostCopy(text);
      return [
        {
          id: `linkedin:${id}`,
          source: "linkedin",
          kind: "post",
          ...copy,
          url: textOf(record.url),
          author: textOf(author?.name) ?? textOf(author?.handle),
          publishedAt: epochSecondsToIso(record.createdUtc),
          image: postImage(record.images, record.videoThumbnail, copy.title),
        },
      ];
    })
    .filter(isUsable);
}
