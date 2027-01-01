// The published snapshot: read, compared, settled and written down.
//
// The snapshot carries a `generatedAt` stamp, so a naive rewrite "changes"
// the file on every run even when not a single item moved — and in CI every
// change is a published snapshot and a full Pages rebuild. Twelve cycles a day
// of identical items is exactly the churn this guard exists to swallow: the
// file is only rewritten when the items themselves differ, or when a paid lane
// was tried and the attempt has to be remembered (see recordAttempt).

import { readFile, writeFile } from "node:fs/promises";
import { asRecord } from "./feeds.mjs";
import {
  THUMBS_DIR_URL,
  mirrorThumbnails,
  pruneThumbnails,
  repairThumbnails,
  rightSizeThumbnails,
} from "./thumbnails.mjs";

export const LIVE_JSON_URL = new URL("../../src/lib/media/live.json", import.meta.url);
const VIDEOS_JSON_URL = new URL("../../src/lib/media/videos.json", import.meta.url);

/**
 * One canonical text for a JSON value: keys sorted, undefined dropped, so
 * two items compare equal whenever JSON.stringify would print them the same
 * regardless of the order their normalizer happened to assign the keys.
 */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = asRecord(value);
  if (!record) return JSON.stringify(value) ?? "null";
  const entries = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
  return `{${entries.join(",")}}`;
}

/**
 * Whether the run produced exactly the previous snapshot's items, in the
 * same order. Only the items count — `generatedAt` is deliberately outside
 * the comparison, since it is new on every run by construction.
 */
export function snapshotUnchanged(previousItems, nextItems) {
  return (
    previousItems.length === nextItems.length &&
    canonicalJson(previousItems) === canonicalJson(nextItems)
  );
}

/**
 * Takes a run's items to the form they are published in: pictures mirrored
 * (unless `mirror` is off), checked and right-sized, files nothing uses
 * pruned. Also says whether the result is the previous snapshot over again.
 *
 * It works on copies. An item carried forward is the previous snapshot's own
 * object, and these steps rewrite an item's picture in place. Rewritten
 * there, it would change on both sides of the comparison: a run that
 * right-sized it would call itself unchanged and leave live.json pointing at
 * the file from before.
 */
export async function settleItems(
  previousItems,
  items,
  { mirror = true, dir = THUMBS_DIR_URL } = {},
) {
  const next = structuredClone(items);
  // All before comparing: the previous snapshot already points at local
  // files, and a fresh item only matches it once its src has been rewritten
  // to the same one. Every step is idempotent for identical images.
  const thumbs = mirror
    ? await mirrorThumbnails(next, dir, previousItems)
    : { mirrored: 0, kept: 0 };
  await repairThumbnails(next, dir);
  const sized = await rightSizeThumbnails(next, dir);
  await pruneThumbnails(next, dir);
  return {
    items: next,
    thumbs,
    sized,
    unchanged: snapshotUnchanged(previousItems, next),
  };
}

/**
 * The previous snapshot's items whose source has no feed registered this run.
 * A source that is not configured — the paid lanes on a keyless laptop, say —
 * is not a feed that failed; it is simply absent, and absent must never mean
 * deleted. Without this, a by-hand baseline refresh would drop every post CI
 * last fetched and the thumbnail prune would delete their pictures with them.
 * To retire a source on purpose, delete the media-snapshot branch
 * (`git push origin --delete media-snapshot`): CI reads the previous snapshot
 * from that branch, not from main, so a hand edit to main's live.json is
 * overlaid away on the next run and the items ride on. With the branch gone,
 * the overlay's missing-branch fallback rebuilds from main's baseline instead.
 */
export function carriedUnconfigured(previousItems, feedNames) {
  const configured = new Set(feedNames);
  return previousItems.filter(
    (item) => typeof item?.source === "string" && !configured.has(item.source),
  );
}

/**
 * The videos entered by hand. No feed lists them, but their pictures sit on
 * YouTube's servers: in the snapshot they are mirrored, kept and pruned like
 * any other, and the site takes the copy (mergeMedia in store.ts). A list that
 * cannot be read gives undefined, so what was published before is carried on.
 */
export async function handEnteredVideos() {
  try {
    const videos = JSON.parse(await readFile(VIDEOS_JSON_URL, "utf8"));
    if (!Array.isArray(videos)) throw new Error("not a list");
    return videos;
  } catch (error) {
    console.warn(`refresh-media: no list of videos (${error?.message ?? error})`);
    return undefined;
  }
}

/** The previous snapshot, with no items when there is nothing readable yet. */
export async function previousSnapshot() {
  let parsed;
  try {
    parsed = asRecord(JSON.parse(await readFile(LIVE_JSON_URL, "utf8")));
  } catch {
    parsed = undefined;
  }
  return {
    ...parsed,
    items: Array.isArray(parsed?.items) ? parsed.items : [],
    anyapiAttempts: asRecord(parsed?.anyapiAttempts),
  };
}

/**
 * Writes down that a paid lane is about to be tried, BEFORE it is: the slot is
 * spent whether the call then succeeds, fails, answers with nothing usable, or
 * takes the run down with it. Everything else in live.json is written back as
 * it was, so none of those endings can cost an item. A failed write throws,
 * and the caller must not make the call: spending that cannot be recorded
 * would be spent again on the next run.
 *
 * live.json is where this lives because the media-snapshot branch carries that
 * file from one CI run to the next, and the site ignores the extra field. The
 * publish step compares tree ids, so a run that found nothing new still
 * publishes and deploys once to save the time — at most once per lane per
 * slot, and once for the pair when both are tried in the same run, as they
 * normally are.
 */
export async function recordAttempt(snapshot, lane, now) {
  const anyapiAttempts = {
    ...snapshot.anyapiAttempts,
    [lane]: now.toISOString(),
  };
  await writeFile(
    LIVE_JSON_URL,
    `${JSON.stringify({ ...snapshot, anyapiAttempts }, null, 2)}\n`,
  );
  snapshot.anyapiAttempts = anyapiAttempts;
}
