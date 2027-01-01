import type { MediaItem } from "./types";

/** How deep the wall ever reads into one filter's list: two faces of at most
    three columns, seven plates each (MediaWall.tsx). */
export const WALL_CAPACITY = 2 * 3 * 7;

/** What the page prints of an item. The rest of the schema is for the feeds. */
export type PrintedMedia = Pick<
  MediaItem,
  | "id" | "source" | "kind" | "title" | "excerpt" | "url" | "author"
  | "publishedAt" | "watchedAt" | "readAt" | "rating" | "year"
> & {
  image?: Omit<NonNullable<MediaItem["image"]>, "alt"> & { alt?: string };
  isRewatch?: boolean;
  isReading?: boolean;
};

/* LinkedIn has no bold, so writers paste mathematical letters that look bold:
   "𝟭𝘀𝘁" for "1st". Our type has none of them, so a headline changes face halfway,
   and a screen reader spells them out one symbol at a time or skips them. The
   alphabets have holes that older letters fill (the italic h is ℎ), which count
   only beside one of their own. A superscript (2⁸) is not one: it means more
   than its digit. */
const HOLES = String.raw`\u2102\u210a-\u2113\u2115\u2119-\u211d\u2124\u2128\u212c\u212d\u212f-\u2131\u2133\u2134`;
const STYLED = new RegExp(
  String.raw`[${HOLES}]*[\u{1d400}-\u{1d7ff}][\u{1d400}-\u{1d7ff}${HOLES}]*`,
  "gu",
);

export const plainLetters = (text: string): string =>
  text.replace(STYLED, (run) => run.normalize("NFKC"));

/* A post can be nothing but a link. As one unbroken word it ran off its plate
   and was cut in the middle of a letter. It is set the way a magazine prints
   an address: without the scheme, and free to turn a line after a slash or
   before a dot (\u200b is a break nobody sees). The plate's own link keeps the
   address whole. */
const ADDRESS = /https?:\/\/(?:www\.)?([^\s/]\S*)/giu;

export const plainAddresses = (text: string): string =>
  text.replace(ADDRESS, (_, address: string) =>
    address
      .replace(/\/$/u, "")
      .replace(/\/+(?=[^/])/gu, "$&\u200b")
      .replace(/(?<=[^.\u200b])[.?&#=_-](?=[^.])/gu, "\u200b$&"),
  );

/** The days printed on the site are Alan's, not UTC's: a post sent on a Sunday
    evening in Vancouver is already Monday's in UTC. The bookshelf keeps the same
    days (scripts/lib/goodreads.mjs). */
const HOME_TIME_ZONE = "America/Vancouver";

/** The day something was posted, as "2026-12-27". A time of exactly midnight UTC
    stands for a date that came without an hour, and is that day everywhere. */
export function dayPosted(iso: string): string {
  const posted = new Date(iso);
  if (posted.getTime() % 86_400_000 === 0) return posted.toISOString().slice(0, 10);
  // Canada writes its dates the way ISO does.
  return new Intl.DateTimeFormat("en-CA", { timeZone: HOME_TIME_ZONE }).format(posted);
}

/** The items some filter can seat, without the fields no plate prints. The
    excerpt is one of them: the drifting wall hides it (library.css), and with
    it every page and the first script were some 4 KB heavier, zipped. */
export function printedMedia(items: readonly MediaItem[]): PrintedMedia[] {
  const seats = new Map<string, number>();
  const seated = (list: string) => {
    const taken = seats.get(list) ?? 0;
    seats.set(list, taken + 1);
    return taken < WALL_CAPACITY;
  };
  return items
    .filter((item) => {
      const inAll = seated("all");
      const inKind = seated(item.kind);
      return inAll || inKind;
    })
    .map((item) => {
      const { id, source, kind, url, author, rating, year } = item;
      const { publishedAt, watchedAt, readAt, image, isRewatch, isReading } = item;
      return {
        id, source, kind, title: plainAddresses(plainLetters(item.title)), url, author, rating, year,
        ...(publishedAt && { publishedAt: dayPosted(publishedAt) }),
        watchedAt, readAt,
        ...(image && {
          image: {
            src: image.src,
            width: image.width,
            height: image.height,
            // Only a photograph's alt is read out; a cover's title is beside it.
            ...(kind === "photo" && { alt: image.alt }),
          },
        }),
        ...(isRewatch && { isRewatch }),
        ...(isReading && { isReading }),
      } as PrintedMedia;
    });
}
