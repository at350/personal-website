// The bookshelf, read from Goodreads' public shelf widget.
//
// Goodreads closed its shelf RSS feeds in October 2026. The widget that members
// put on their own sites still answers without a key: a script that holds the
// shelf as HTML. It says less than the feed did. It has no dates, no year, and
// only the start of a long review, so withKnownBooks fills those from the
// previous snapshot.

import { stripHtml, truncate } from "./text.mjs";

/** The most books the widget gives for one shelf. */
const SHELF_LIMIT = 100;
/** The days printed on the site are Alan's, not UTC's. */
const HOME_TIME_ZONE = "America/Vancouver";

/** `visit` must be new for each request: Goodreads answers a `widget_id` it has
    seen before with the old answer, even when another shelf is asked for. */
export function shelfWidgetUrl(userId, shelf, visit) {
  const query = new URLSearchParams({
    shelf,
    num_books: String(SHELF_LIMIT),
    sort: "date_added",
    order: "d",
    show_author: "1",
    show_cover: "1",
    show_rating: "1",
    show_review: "1",
    show_title: "1",
    widget_id: visit,
  });
  return `https://www.goodreads.com/review/custom_widget/${encodeURIComponent(userId)}?${query}`;
}

/** The HTML inside the script's one string, with its escapes undone. The string
    is one line: its own line breaks are escaped. */
function widgetHtml(script) {
  const literal = /widget_code = '(.*)'/.exec(script)?.[1];
  return literal?.replace(/\\([^])/g, (_, char) => (char === "n" ? "\n" : char));
}

/** The contents of one of a book's parts, such as its title. Parts do not nest. */
function part(html, name) {
  const start = html.indexOf(`<div class="gr_custom_${name}_`);
  if (start === -1) return "";
  const open = html.indexOf(">", start) + 1;
  const end = html.indexOf("</div>", open);
  return html.slice(open, end === -1 ? undefined : end);
}

/** The id of a book the widget has no cover of: the cover is what names the book. */
const COVERLESS_ID = "goodreads:review-";
const COVER_ID = /\/books\/\d+[a-z]\/(\d+)\./;

/** The widget sends a 50 to 75 pixel cover; the CDN has a larger one under the
    same name. The stock "nophoto" picture has no size to change. */
const largeCover = (src) => src?.replace(/\._S[XY]\d+_\./, "._SX318_.");

/**
 * The books on one shelf. Throws when the answer is not that shelf: a page that
 * parses to no books would otherwise pass for an empty shelf, and take its books
 * off the site.
 */
export function booksFromWidget(script, shelf) {
  const html = widgetHtml(script) ?? "";
  const named = /\/review\/list\/[^"?]*\?shelf=([\w-]+)/.exec(html)?.[1];
  if (named !== shelf) {
    throw new Error(`goodreads/${shelf}: the answer is not this shelf (${named ?? "no shelf"})`);
  }
  return html
    .split('<div class="gr_custom_each_container_')
    .slice(1)
    .map((book) => {
      const title = stripHtml(part(book, "title"));
      const cover = /<img[^<>]*\ssrc="([^"]+)"/.exec(part(book, "book_container"))?.[1];
      const bookId = COVER_ID.exec(cover ?? "")?.[1];
      const review = /\/review\/show\/(\d+)/.exec(book)?.[1];
      const excerpt = stripHtml(part(book, "review"));
      const stars = part(book, "rating").split("red_star_active").length - 1;
      return {
        id: bookId ? `goodreads:${bookId}` : `${COVERLESS_ID}${review}`,
        source: "goodreads",
        kind: "book",
        title,
        url: review && `https://www.goodreads.com/review/show/${review}`,
        author: stripHtml(part(book, "author")).replace(/^by /, "") || undefined,
        excerpt: excerpt ? truncate(excerpt, 280) : undefined,
        rating: stars || undefined,
        isReading: shelf === "currently-reading" || undefined,
        image: cover ? { src: largeCover(cover), alt: truncate(`Cover of ${title}`, 240) } : undefined,
      };
    });
}

const reviewOf = (book) => /\/review\/show\/(\d+)/.exec(book?.url ?? "")?.[1];

/** The widget cuts a long review short; the snapshot can hold more of it. */
function longerReview(fresh, known) {
  const start = fresh?.replace(/\s*(?:\.\.\.|…)$/, "");
  return start !== fresh && known?.startsWith(start) ? known : fresh;
}

const dayAt = (now) =>
  `${new Intl.DateTimeFormat("en-CA", { timeZone: HOME_TIME_ZONE }).format(now)}T00:00:00.000Z`;

/**
 * The shelves with what the widget leaves out. A book known from before keeps
 * its dates, year and cover. One that began with the stock picture, which its id
 * still says, takes the shelf's picture each time, since a real cover can come
 * later. A book that is new, or that moved to the read shelf, did so since the
 * last run, so it takes this run's time. With no books known at all, nothing
 * says when, and the dates stay out.
 */
export function withKnownBooks(books, previous, now = new Date()) {
  const known = previous.filter((item) => item?.source === "goodreads");
  const byReview = new Map(known.map((book) => [reviewOf(book), book]));
  const byId = new Map(known.map((book) => [book.id, book]));
  return books.map((book) => {
    const old = byReview.get(reviewOf(book)) ?? byId.get(book.id);
    const startedCoverless = old?.id.startsWith(COVERLESS_ID);
    const finished = Boolean(old?.isReading) && !book.isReading;
    const isNews = finished || (!old && known.length > 0);
    return {
      id: old?.id ?? book.id,
      source: book.source,
      kind: book.kind,
      title: book.title,
      url: book.url,
      author: book.author,
      excerpt: longerReview(book.excerpt, old?.excerpt),
      publishedAt: isNews ? now.toISOString() : old?.publishedAt,
      readAt: finished ? dayAt(now) : book.isReading ? undefined : old?.readAt,
      rating: book.rating,
      year: old?.year,
      isReading: book.isReading,
      image: (startedCoverless ? book.image : old?.image) ?? book.image,
    };
  });
}
