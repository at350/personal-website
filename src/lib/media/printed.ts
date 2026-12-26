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
      const { id, source, kind, title, url, author, rating, year } = item;
      const { publishedAt, watchedAt, readAt, image, isRewatch, isReading } = item;
      return {
        id, source, kind, title, url, author, rating, year,
        publishedAt, watchedAt, readAt,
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
