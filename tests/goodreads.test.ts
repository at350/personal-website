import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { MediaItemSchema, type MediaItem } from "@/lib/media/types";

type Book = Partial<MediaItem> & { id: string };
let shelf: {
  shelfWidgetUrl: (userId: string, shelf: string, visit: string) => string;
  booksFromWidget: (script: string, shelf: string) => Book[];
  withKnownBooks: (books: Book[], previous: unknown[], now?: Date) => Book[];
};

beforeAll(async () => {
  shelf = await import(
    /* @vite-ignore */ pathToFileURL(resolve(process.cwd(), "scripts/lib/goodreads.mjs")).href
  );
});

const fixture = (name: string) =>
  readFileSync(join(process.cwd(), "tests/fixtures", name), "utf8");
const READ = fixture("goodreads-read.widget.js");
const READING = fixture("goodreads-reading.widget.js");
const NOW = new Date("2026-12-26T18:00:00.000Z");

const emptied = (script: string) =>
  script.replace(/ {6}<div class=\\"gr_custom_each_container_[^]*?(?= {2}<br style)/, "");

/** The shelf as Goodreads sends it while it has no cover of the book. */
const NO_COVER = "https://s.gr-assets.com/assets/nophoto/book/111x148-bcc0.png";
const coverless = (script: string) =>
  script.replace(/https:\/\/i\.gr-assets\.com[^"\\]+/, NO_COVER);

describe("booksFromWidget", () => {
  it("reads each book with its author, stars, review and a large cover", () => {
    const books = shelf.booksFromWidget(READ, "read");
    expect(books.map((book) => book.id)).toEqual([
      "goodreads:99561",
      "goodreads:1358",
      "goodreads:127280527",
      "goodreads:253197",
      "goodreads:55145261",
    ]);
    expect(books[2]).toEqual({
      id: "goodreads:127280527",
      source: "goodreads",
      kind: "book",
      title: "Big Ideas, Little Pictures: Explaining the World One Sketch at a Time",
      url: "https://www.goodreads.com/review/show/7869033955",
      author: "Jono Hey",
      excerpt: "super cool",
      rating: 5,
      isReading: undefined,
      image: {
        src: "https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1719396734l/127280527._SX318_.jpg",
        alt: "Cover of Big Ideas, Little Pictures: Explaining the World One Sketch at a Time",
      },
    });
    for (const book of books) expect(MediaItemSchema.safeParse(book).success).toBe(true);
  });

  it("undoes both layers of quoting", () => {
    expect(shelf.booksFromWidget(READ, "read")[3]?.title).toBe(
      "How to Win at College: Surprising Secrets for Success from the Country's Top Students",
    );
  });

  it("leaves a book with no stars unrated", () => {
    expect(shelf.booksFromWidget(READ, "read")[0]?.rating).toBeUndefined();
  });

  it("marks the currently-reading shelf as open books", () => {
    expect(shelf.booksFromWidget(READING, "currently-reading")).toMatchObject([
      { title: "Atonement", isReading: true },
    ]);
  });

  it("keeps the stock picture of a book with no cover, and knows the book by its review", () => {
    const [book] = shelf.booksFromWidget(coverless(READING), "currently-reading");
    expect(book?.image?.src).toBe(NO_COVER);
    expect(book?.id).toBe("goodreads:review-7869036763");
  });

  it("takes an empty shelf for what it is", () => {
    expect(shelf.booksFromWidget(emptied(READING), "currently-reading")).toEqual([]);
  });

  it.each([
    ["the other shelf, from Goodreads' cache", READ],
    ["a page that asks for a sign-in", "<html><body>Sign in</body></html>"],
    ["a widget that Goodreads calls incorrect", "var widget_code = '  This widget is not correct.'"],
    ["nothing", ""],
  ])("throws on %s, so the books stay on the site", (_, script) => {
    expect(() => shelf.booksFromWidget(script, "currently-reading")).toThrow(/not this shelf/);
  });

  it("reads a script made to stall a pattern in a moment", () => {
    const start = performance.now();
    for (const text of ["\\\\".repeat(200_000), "a".repeat(400_000), "<img ".repeat(80_000)]) {
      expect(() => shelf.booksFromWidget(`var widget_code = '${text}`, "read")).toThrow();
      shelf.booksFromWidget(READ.replace("super cool", text), "read");
    }
    expect(performance.now() - start).toBeLessThan(3_000);
  });
});

describe("shelfWidgetUrl", () => {
  it("asks for one shelf, with an id Goodreads has not seen", () => {
    const url = new URL(shelf.shelfWidgetUrl("1/2", "read", "77"));
    expect(url.pathname).toBe("/review/custom_widget/1%2F2");
    expect(url.searchParams.get("shelf")).toBe("read");
    expect(url.searchParams.get("widget_id")).toBe("77");
  });
});

describe("withKnownBooks", () => {
  const book = (more: Partial<MediaItem> = {}): Book => ({
    id: "goodreads:1",
    source: "goodreads",
    kind: "book",
    title: "Atonement",
    url: "https://www.goodreads.com/review/show/10",
    ...more,
  });
  const known = book({
    url: "https://www.goodreads.com/review/show/10?utm_source=rss",
    publishedAt: "2025-11-09T07:14:16.000Z",
    year: 2001,
    image: { src: "/media/thumbs/a.jpg", alt: "Cover of Atonement" },
  });

  it("gives a book its cover when Goodreads gets one, under the id it began with", () => {
    const [stock] = shelf.booksFromWidget(coverless(READING), "currently-reading");
    // As the job publishes it: the stock picture is by then a file of ours.
    const published = { ...stock, image: { src: "/media/thumbs/b.png", alt: "Cover of Atonement" } };
    const fresh = shelf.booksFromWidget(READING, "currently-reading");
    const [next] = shelf.withKnownBooks(fresh, [published], NOW);
    expect(next?.id).toBe("goodreads:review-7869036763");
    expect(next?.image).toEqual(fresh[0]?.image);
  });

  it("keeps the dates, year and cover the widget leaves out", () => {
    const old = { ...known, readAt: "2025-11-08T00:00:00.000Z" };
    const [next] = shelf.withKnownBooks([book({ rating: 4 })], [old], NOW);
    expect(next).toMatchObject({
      publishedAt: old.publishedAt,
      readAt: old.readAt,
      year: 2001,
      image: old.image,
      rating: 4,
    });
  });

  it("knows a book by its review when its cover, and so its id, has changed", () => {
    const [next] = shelf.withKnownBooks([book({ id: "goodreads:2" })], [known], NOW);
    expect(next).toMatchObject({ id: "goodreads:1", year: 2001 });
  });

  it("dates a new book to this run", () => {
    const other = book({ id: "goodreads:9", url: "https://www.goodreads.com/review/show/90" });
    const [next] = shelf.withKnownBooks([other], [known], NOW);
    expect(next?.publishedAt).toBe(NOW.toISOString());
    expect(next?.readAt).toBeUndefined();
  });

  it("invents no dates when no books are known yet", () => {
    const film = { id: "letterboxd:1", source: "letterboxd" };
    expect(shelf.withKnownBooks([book()], [film], NOW)[0]?.publishedAt).toBeUndefined();
  });

  it("dates a finished book to the day at home, not in UTC", () => {
    const lateEvening = new Date("2026-12-27T05:00:00.000Z");
    const [next] = shelf.withKnownBooks([book()], [{ ...known, isReading: true }], lateEvening);
    expect(next).toMatchObject({
      publishedAt: lateEvening.toISOString(),
      readAt: "2026-12-26T00:00:00.000Z",
    });
  });

  it("keeps the longer review only while the widget's is the start of it", () => {
    const old = { ...known, excerpt: "A long look at guilt, and at what a story can mend." };
    const excerpt = (text?: string) =>
      shelf.withKnownBooks([book({ excerpt: text })], [old], NOW)[0]?.excerpt;
    expect(excerpt("A long look at guilt, ...")).toBe(old.excerpt);
    expect(excerpt("Changed my mind ...")).toBe("Changed my mind ...");
    expect(excerpt(undefined)).toBeUndefined();
  });
});
