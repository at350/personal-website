// Keeps the film log whole when the feed no longer is.
//
// Letterboxd's RSS is a window onto the newest entries of the diary, not the
// diary. It once held fifty and now holds ten, and a lane that publishes just
// what the feed returned forgets every film the moment ten newer ones are
// logged. So a feed that answered is laid over the films already published:
//
//   - what the feed holds wins, so an edited rating or a new review lands;
//   - a film from before the feed's oldest entry is out of its sight, and stays;
//   - a film the feed should show and does not was deleted on Letterboxd, and
//     goes.
//
// Nothing limits how many are kept. A film from before the window can only be
// retired by hand: see "Library refresh" in the README.
//
// The films lost before this rule existed come back from main's baseline copy
// of the snapshot, which the workflow sets aside before it overlays the live
// one (MEDIA_BASELINE_DIR). That heals once and then finds nothing to do.

import { constants } from "node:fs";
import { copyFile, mkdir, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const SOURCE = "letterboxd";
/** A diary entry keeps its number when a review is added to it; only the word
    in front changes. A list's number is counted apart, and is not one. */
const DIARY_ENTRY = /^letterboxd:letterboxd-(?:watch|review)-(\d+)$/;
/** The hash that a mirrored poster and its right-sized sibling share. */
const POSTER_HASH = /^\/media\/thumbs\/([0-9a-f]{12})\./;

const isFilm = (item) => item?.source === SOURCE && typeof item.id === "string";

const entryNumber = (film) => DIARY_ENTRY.exec(film.id)?.[1];
const entryKey = (film) => entryNumber(film) ?? film.id;

/** When the entry was posted, in ms, or undefined when it does not say. */
function postedAt(film) {
  const time = Date.parse(film.publishedAt ?? "");
  return Number.isNaN(time) ? undefined : time;
}

function oldestOf(films) {
  const times = films.map(postedAt).filter((time) => time !== undefined);
  return times.length > 0 ? Math.min(...times) : undefined;
}

/** Newest first, undated last. Entries posted in the same second follow their
    numbers, so the order never depends on which list a film came from. */
function newestFirst(a, b) {
  const [timeA, timeB] = [postedAt(a) ?? -Infinity, postedAt(b) ?? -Infinity];
  if (timeA !== timeB) return timeB - timeA;
  return Number(entryNumber(b) ?? -1) - Number(entryNumber(a) ?? -1);
}

/**
 * Lays the films a feed returned over the ones already published, and brings
 * back what `baseline` still has from before them both.
 *
 * Where the dates cannot settle it, nothing changes hands: a published film
 * is dropped only on proof that it was deleted, and a baseline film returns
 * only on proof that it was cut off. An undated film stays if it is published
 * and stays out if it is not, and so do all of them when the feed itself
 * carries no date to measure from. A film posted in the very second of the
 * feed's oldest entry counts as older, since the feed may have been cut there.
 */
export function mergeFilms({ feed, previous, baseline = [] }) {
  const films = new Map();
  for (const film of feed) {
    if (!films.has(entryKey(film))) films.set(entryKey(film), film);
  }
  const published = previous.filter(isFilm);
  const windowStart = oldestOf(feed);

  let kept = 0;
  let deleted = 0;
  for (const film of published) {
    if (films.has(entryKey(film))) continue;
    const time = postedAt(film);
    if (windowStart === undefined || time === undefined || time <= windowStart) {
      films.set(entryKey(film), film);
      kept += 1;
    } else {
      deleted += 1;
    }
  }

  // Only from before the published films too. A film missing from among them
  // was deleted while the feed could still show it, and without this it would
  // come back from the baseline as soon as the window had moved past it.
  const cutOff = Math.min(windowStart ?? -Infinity, oldestOf(published) ?? Infinity);
  const recovered = [];
  for (const film of baseline.filter(isFilm)) {
    if (films.has(entryKey(film)) || !((postedAt(film) ?? Infinity) <= cutOff)) continue;
    films.set(entryKey(film), film);
    recovered.push(film);
  }

  return { films: [...films.values()].sort(newestFirst), kept, deleted, recovered };
}

/** The items of the baseline copy in `dir`, or [] when there is none to read. */
async function baselineItems(dir) {
  if (!dir) return [];
  try {
    const parsed = JSON.parse(await readFile(join(dir, "live.json"), "utf8"));
    return Array.isArray(parsed?.items) ? parsed.items : [];
  } catch (error) {
    console.warn(
      `refresh-media: letterboxd: no baseline to recover films from ` +
        `(${error?.message ?? error})`,
    );
    return [];
  }
}

/**
 * Copies the posters of recovered films, right-sized siblings included, in
 * beside the live ones. A file already there is left alone. One that cannot
 * be had is only warned about: repairThumbnails then takes the picture off
 * its film, and the film stays.
 */
async function copyPosters(films, from, thumbsDir) {
  const hashes = new Set(
    films.map((film) => POSTER_HASH.exec(film.image?.src ?? "")?.[1]).filter(Boolean),
  );
  if (hashes.size === 0) return;
  try {
    await mkdir(thumbsDir, { recursive: true });
    for (const file of await readdir(from)) {
      if (!hashes.has(file.split(".")[0])) continue;
      await copyFile(
        join(from, file),
        new URL(file, thumbsDir),
        constants.COPYFILE_EXCL,
      ).catch((error) => {
        if (error?.code !== "EEXIST") throw error;
      });
    }
  } catch (error) {
    console.warn(
      `refresh-media: letterboxd: could not copy every recovered poster ` +
        `(${error?.message ?? error})`,
    );
  }
}

/**
 * The whole film lane for a run whose feed answered: `feed` merged with the
 * `previous` snapshot's items and, when `baselineDir` holds one, main's
 * baseline (`live.json` beside a `thumbs/` directory). Recovered posters are
 * in `thumbsDir` when this returns, ahead of the steps that check and prune it.
 */
export async function withFilmHistory(feed, previous, { baselineDir, thumbsDir }) {
  const { films, kept, deleted, recovered } = mergeFilms({
    feed,
    previous,
    baseline: await baselineItems(baselineDir),
  });
  if (recovered.length > 0) {
    await copyPosters(recovered, join(baselineDir, "thumbs"), thumbsDir);
  }
  console.log(
    `refresh-media: letterboxd: ${feed.length} film(s) in the feed, ` +
      `${kept} kept from before it, ${deleted} deleted from the diary, ` +
      `${recovered.length} recovered from the baseline`,
  );
  return films;
}
