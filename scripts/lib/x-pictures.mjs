// Gives each X post the picture it was posted with.

import { xMediaFromSyndication } from "./feeds.mjs";
import { fetchWithTimeout } from "./fetch.mjs";

// X's public syndication payload, the only place a post's attached media is
// exposed (see xMediaFromSyndication). One quick request per post, so it gets
// a short leash; the enrichment gives up entirely after a few misses, which
// is what a blocked or reshaped endpoint looks like.
const X_SYNDICATION_URL = "https://cdn.syndication.twimg.com/tweet-result";
const X_SYNDICATION_TIMEOUT_MS = 6_000;
const X_SYNDICATION_GIVE_UP_AFTER = 3;

/** The token embedded tweets send. Derived from the id — not a credential. */
function syndicationToken(id) {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
}

/**
 * Give each X post its picture. Best-effort by design: a post is never dropped
 * over a lookup. One that X answered has the picture X named, or none. One
 * whose lookup failed, or was never made, keeps the picture it was published
 * with: the posts are asked for again on every refresh, so a bad day at X would
 * otherwise take down pictures the site already holds.
 */
export async function attachXMedia(items, previous = []) {
  const published = new Map(previous.map((item) => [item?.id, item?.image]));
  let found = 0;
  let kept = 0;
  let misses = 0;
  let reason = "";
  for (const item of items) {
    const id = item.id.slice(2);
    if (/^\d+$/.test(id) && misses < X_SYNDICATION_GIVE_UP_AFTER) {
      const url =
        `${X_SYNDICATION_URL}?id=${encodeURIComponent(id)}` +
        `&token=${syndicationToken(id)}&lang=en`;
      try {
        const response = await fetchWithTimeout(url, {}, X_SYNDICATION_TIMEOUT_MS);
        const image = xMediaFromSyndication(await response.json(), item.title);
        if (image) {
          item.image = image;
          found += 1;
        }
        misses = 0;
        continue;
      } catch (error) {
        misses += 1;
        reason = error?.message ?? String(error);
      }
    }
    const image = published.get(item.id);
    if (image) {
      item.image = image;
      kept += 1;
    }
  }
  const gaveUp = misses >= X_SYNDICATION_GIVE_UP_AFTER;
  if (gaveUp) {
    console.warn(
      `refresh-media: x: gave up on pictures after ${misses} failed lookups ` +
        `in a row (${reason}); posts keep the ones they had`,
    );
  }
  return { found, kept, gaveUp };
}
