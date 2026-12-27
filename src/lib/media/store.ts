import { z } from "zod/mini";
import { MEDIA_SEED } from "./seed";
import { MediaItemSchema, type MediaItem } from "./types";
// `?raw` keeps the import browser-safe and side-steps resolveJsonModule:
// the snapshot is parsed and zod-validated below, item by item.
import liveRaw from "./live.json?raw";

/**
 * The media store merges the build-time snapshot (`live.json`, written by
 * `scripts/refresh-media.mjs`) with the hand-verified seed. The seed wins on
 * id collisions so a feed can never overwrite verified content, except for a
 * book, which changes on its Goodreads shelf after it is entered here. Any
 * invalid snapshot item is silently dropped — failures never break the page.
 */

const LiveSnapshotSchema = z.object({
  items: z._default(z.array(z.unknown()), []),
  generatedAt: z._default(z.nullable(z.string()), null),
});

function parseLiveItems(raw: string): MediaItem[] {
  try {
    const snapshot = z.safeParse(LiveSnapshotSchema, JSON.parse(raw));
    if (!snapshot.success) return [];
    return snapshot.data.items.flatMap((entry) => {
      const item = z.safeParse(MediaItemSchema, entry);
      return item.success ? [item.data] : [];
    });
  } catch {
    return [];
  }
}

function byPublishedAtDesc(a: MediaItem, b: MediaItem): number {
  if (a.publishedAt === b.publishedAt) return 0;
  if (a.publishedAt === undefined) return 1;
  if (b.publishedAt === undefined) return -1;
  // ISO 8601 strings sort chronologically as text.
  return b.publishedAt.localeCompare(a.publishedAt);
}

/**
 * Merge live items into the seed, newest first. The seed wins on id collision,
 * but a book entered by hand only stands in until its shelf is read: the shelf
 * has the rating, the review and the READING mark as they are now.
 */
export function mergeMedia(seed: MediaItem[], live: MediaItem[]): MediaItem[] {
  const byId = new Map<string, MediaItem>();
  for (const item of live) byId.set(item.id, item);
  for (const item of seed) {
    if (item.source === "goodreads" && byId.has(item.id)) continue;
    byId.set(item.id, item);
  }
  return [...byId.values()].sort(byPublishedAtDesc);
}

export function loadMedia(): MediaItem[] {
  return mergeMedia(MEDIA_SEED, parseLiveItems(liveRaw));
}
