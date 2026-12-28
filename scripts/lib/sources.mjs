// Every feed the library can read, and how each one is asked.
//
// Reading an answer into items is feeds.mjs; which variables turn a feed on is
// listed at the top of scripts/refresh-media.mjs.

import {
  fromAnyApiLinkedIn,
  fromAnyApiX,
  fromLetterboxdRss,
  fromSubstackRss,
  fromXApi,
  isUsable,
  xPostsWithMediaListed,
} from "./feeds.mjs";
import { fetchWithTimeout } from "./fetch.mjs";
import { booksFromWidget, shelfWidgetUrl, withKnownBooks } from "./goodreads.mjs";
import { anyapiDue } from "./paid-lanes.mjs";
import { keepXPictures } from "./x-pictures.mjs";

// AnyAPI proxies a live scrape rather than serving a cached file: its
// published p99 for this SKU is ~9.8s, which the shared 10s budget would clip
// into a spurious failure most nights. Give that one call room.
//
// max_cost_usd is a ceiling on each call. AnyAPI serves from its cheapest
// source and falls back to dearer ones, and the dearest LinkedIn source bills
// per post: ten times the flat price or more. Under the ceiling that source is
// skipped, and if no cheaper one can answer the call is refused, unbilled.
const ANYAPI_RUN_URL =
  "https://api.getanyapi.com/v1/run/twitter.user_posts?max_cost_usd=0.001";
const ANYAPI_LINKEDIN_URL =
  "https://api.getanyapi.com/v1/run/linkedin.profile_posts_full?max_cost_usd=0.01";
const ANYAPI_TIMEOUT_MS = 20_000;

const LINKEDIN_POST_LIMIT = 10;

// This site's own letterboxd account. A username is public, so it belongs in
// the repo rather than in a secret: the film log then keeps refreshing without
// any configuration at all. LETTERBOXD_USER overrides it (say, on a fork).
const DEFAULT_LETTERBOXD_USER = "alantai";

// Same reasoning for the goodreads account: the numeric id is in every public
// profile URL, so the bookshelf keeps refreshing with no configuration at
// all. GOODREADS_USER_ID overrides it. Both shelves are read: finished books
// carry a finish date, open ones carry the READING mark.
const DEFAULT_GOODREADS_USER_ID = "169946288";
const GOODREADS_SHELVES = ["read", "currently-reading"];

// Same reasoning for the X handle: it is public, so baking it in keeps the
// posts flowing with only ANYAPI_KEY set. X_HANDLE overrides it.
const DEFAULT_X_HANDLE = "alan_tai1";

// Public profile, same reasoning as the two above.
const DEFAULT_LINKEDIN_URL = "https://www.linkedin.com/in/alan-tai-nu/";

export function configuredFeeds(env, attempts = {}, now = new Date()) {
  /** @type {{ name: string, due?: boolean, run: (job: { previous: any[], outcomes: any[] }) => Promise<any[]> }[]} */
  const feeds = [];
  // `||`, not `??`: an unset repository secret arrives as an empty string.
  const letterboxdUser = env.LETTERBOXD_USER || DEFAULT_LETTERBOXD_USER;
  if (letterboxdUser) {
    const url = `https://letterboxd.com/${encodeURIComponent(letterboxdUser)}/rss/`;
    feeds.push({
      name: "letterboxd",
      run: async () => fromLetterboxdRss(await (await fetchWithTimeout(url)).text()),
    });
  }
  // The book lane rides the same two-hourly cadence with no key and no due
  // gate. One feed covers both shelves: its name doubles as the `source` every
  // book carries, so a shelf that fails carries the whole lane forward instead
  // of deleting the other shelf's history.
  const goodreadsUserId = env.GOODREADS_USER_ID || DEFAULT_GOODREADS_USER_ID;
  if (goodreadsUserId) {
    feeds.push({
      name: "goodreads",
      run: async ({ previous }) => {
        const shelves = await Promise.all(
          GOODREADS_SHELVES.map(async (shelf, index) => {
            const url = shelfWidgetUrl(goodreadsUserId, shelf, `${now.getTime()}${index}`);
            return booksFromWidget(await (await fetchWithTimeout(url)).text(), shelf);
          }),
        );
        return withKnownBooks(shelves.flat(), previous, now).filter(isUsable);
      },
    });
  }
  if (env.SUBSTACK_RSS_URL) {
    feeds.push({
      name: "substack",
      run: async () =>
        fromSubstackRss(await (await fetchWithTimeout(env.SUBSTACK_RSS_URL)).text()),
    });
  }
  // Exactly one feed may be named "x". The name doubles as the `source` its
  // items carry, and carry-forward reclaims a failed feed by matching that
  // name — so a second "x" would double-count every post and leave
  // carry-forward restoring the wrong half. AnyAPI wins where it is
  // configured; the direct (paid) X API stays reachable only without it.
  const xHandle = env.X_HANDLE || DEFAULT_X_HANDLE;
  if (env.ANYAPI_KEY && xHandle) {
    feeds.push({
      name: "x",
      due: anyapiDue(env, attempts.x, now),
      run: async ({ previous, outcomes }) => {
        const response = await fetchWithTimeout(
          ANYAPI_RUN_URL,
          {
            method: "POST",
            headers: {
              // The key travels in the header only; it is never logged, and
              // the error path below prints the URL, not the request.
              Authorization: `Bearer ${env.ANYAPI_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ handle: xHandle }),
          },
          ANYAPI_TIMEOUT_MS,
        );
        const timeline = await response.json();
        const posts = fromAnyApiX(timeline, xHandle);
        const listed = xPostsWithMediaListed(timeline);
        const kept = keepXPictures(posts, listed, previous);
        const pictured = posts.filter((post) => post.image).length;
        console.log(
          `refresh-media: x: ${pictured} of ${posts.length} post(s) ` +
            `carry an image (${kept} from the previous snapshot)`,
        );
        // The posts still arrive without them, so only this says they stopped.
        outcomes.push({ feed: "x pictures", ok: listed.size > 0, paid: true });
        return posts;
      },
    });
  } else if (env.X_BEARER_TOKEN && env.X_USER_ID) {
    const url =
      `https://api.x.com/2/users/${encodeURIComponent(env.X_USER_ID)}` +
      `/tweets?max_results=25&tweet.fields=created_at`;
    feeds.push({
      name: "x",
      run: async () => {
        const response = await fetchWithTimeout(url, {
          headers: { Authorization: `Bearer ${env.X_BEARER_TOKEN}` },
        });
        return fromXApi(await response.json());
      },
    });
  }
  // Reuses ANYAPI_KEY — no second credential.
  const linkedinUrl = env.LINKEDIN_PROFILE_URL || DEFAULT_LINKEDIN_URL;
  if (env.ANYAPI_KEY && linkedinUrl) {
    feeds.push({
      name: "linkedin",
      due: anyapiDue(env, attempts.linkedin, now),
      run: async () => {
        const response = await fetchWithTimeout(
          ANYAPI_LINKEDIN_URL,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${env.ANYAPI_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              url: linkedinUrl,
              limit: LINKEDIN_POST_LIMIT,
              // A bare repost carries no copy of ours to print.
              includeReposts: false,
            }),
          },
          ANYAPI_TIMEOUT_MS,
        );
        return fromAnyApiLinkedIn(await response.json());
      },
    });
  }
  return feeds;
}
