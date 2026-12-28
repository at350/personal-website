// Refreshes the build-time media snapshot at src/lib/media/live.json.
//
// For each configured feed it fetches, normalizes, and collects items; the
// snapshot is rewritten only when at least one feed succeeded, so a bad cron
// run can never blank the library. A feed that fails — or answers with no
// usable items — keeps whatever it contributed to the previous snapshot, so
// one source going dark never deletes another source's history. Letterboxd's
// feed holds only the newest films, so what it returns is laid over the films
// already published rather than put in their place
// (scripts/lib/film-history.mjs). The snapshot also remembers when each paid
// lane was last tried (`anyapiAttempts`), which is what holds those lanes to
// twice a week. The site merges this snapshot with the hand-verified seed at
// load time (the seed wins on id collisions, except for books: see
// src/lib/media/store.ts). Always exits 0 (cron-safe).
//
// The videos entered by hand (src/lib/media/videos.json) ride along, only so
// that their pictures are mirrored too.
//
// Thumbnails are mirrored into public/media/thumbs/, and any wider than its
// plate can show gets a right-sized WebP sibling the item points at instead
// (scripts/lib/right-size.mjs). `--right-size-only` does just that last step
// for the snapshot already on disk, asking no feed: it is how the offline
// baseline on main gets its siblings.
//
// The parts are in scripts/lib/: sources.mjs asks each feed, feeds.mjs reads its
// answer into items, paid-lanes.mjs says when a paid lane is due, thumbnails.mjs
// keeps the pictures, and snapshot.mjs reads and compares live.json.
//
// Env (every feed is optional; unconfigured feeds are skipped):
//   LETTERBOXD_USER            letterboxd username -> https://letterboxd.com/<user>/rss/
//                              defaults to this site's own account, so
//                              `npm run refresh-media` works with no env at all
//   MEDIA_BASELINE_DIR         a copy of main's live.json and thumbs/, to recover
//                              films the snapshot has lost; CI sets it, and
//                              without it nothing is recovered
//   MEDIA_REPORT               a file to write what became of each feed to; CI
//                              opens and closes issues from it
//   GOODREADS_USER_ID          numeric goodreads user id -> the "read" and
//                              "currently-reading" shelves (public widget);
//                              defaults to this site's own account
//   SUBSTACK_RSS_URL           full substack feed url
//   ANYAPI_KEY                 anyapi.com key -> recent X posts AND linkedin
//                              posts (preferred; one key serves both)
//   X_HANDLE                   X handle for the anyapi lookup, no leading @;
//                              defaults to this site's own account
//   LINKEDIN_PROFILE_URL       full public linkedin profile url;
//                              defaults to this site's own account
//   ANYAPI_ALWAYS=1            fetch the paid X and linkedin lanes even when
//                              they are not due (each is tried once per
//                              twice-weekly slot)
//   X_BEARER_TOKEN + X_USER_ID X API v2 recent posts (fallback, only used
//                              when ANYAPI_KEY is absent)

import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";
import { withFilmHistory } from "./lib/film-history.mjs";
import {
  LIVE_JSON_URL,
  carriedUnconfigured,
  handEnteredVideos,
  previousSnapshot,
  recordAttempt,
  settleItems,
} from "./lib/snapshot.mjs";
import { configuredFeeds } from "./lib/sources.mjs";
import { THUMBS_DIR_URL } from "./lib/thumbnails.mjs";

async function main() {
  // One clock reading for the whole run, so the time a lane was judged due at
  // is the time recorded for it: a run that straddles a slot's opening cannot
  // use the new slot up by accident.
  const now = new Date();
  const snapshot = await previousSnapshot();
  const feeds = configuredFeeds(process.env, snapshot.anyapiAttempts, now);
  if (feeds.length === 0) {
    console.log(
      "refresh-media: no feeds configured " +
        "(set LETTERBOXD_USER, SUBSTACK_RSS_URL, ANYAPI_KEY, or " +
        "X_BEARER_TOKEN+X_USER_ID); leaving live.json untouched.",
    );
    return;
  }

  // Each feed name doubles as the `source` its items carry, so a feed that
  // fails this run can hand back exactly what it contributed last run.
  const previous = snapshot.items;
  const items = [];
  let succeeded = 0;
  // What became of each feed that was asked: scripts/feed-issues.mjs reads it.
  const outcomes = [];
  for (const feed of feeds) {
    // A feed that is configured but not due this cycle is neither a success
    // nor a failure: it keeps exactly what it contributed last run, and does
    // not count toward the "at least one feed succeeded" gate below.
    if (feed.due === false) {
      const carried = previous.filter((item) => item?.source === feed.name);
      items.push(...carried);
      console.log(
        `refresh-media: ${feed.name}: not due this cycle, ` +
          `keeping ${carried.length} item(s)`,
      );
      continue;
    }

    let feedItems;
    try {
      // Only the paid lanes carry `due` at all.
      if (feed.due) await recordAttempt(snapshot, feed.name, now);
      feedItems = await feed.run({ previous, outcomes });
    } catch (error) {
      feedItems = undefined;
      console.warn(
        `refresh-media: ${feed.name}: failed (${error?.message ?? error})`,
      );
    }

    // An empty result from a feed that answered is treated as a failure: a
    // 200 that yields nothing is far more often an error page or a changed
    // format than a genuinely emptied diary, and running with it would drop
    // every film from the library.
    if (feedItems !== undefined && feedItems.length === 0) {
      console.warn(`refresh-media: ${feed.name}: answered with 0 usable item(s)`);
      feedItems = undefined;
    }

    outcomes.push({ feed: feed.name, ok: feedItems !== undefined, paid: Boolean(feed.due) });
    if (feedItems === undefined) {
      const carried = previous.filter((item) => item?.source === feed.name);
      items.push(...carried);
      console.warn(
        `refresh-media: ${feed.name}: carrying ${carried.length} item(s) ` +
          "forward from the previous snapshot",
      );
      continue;
    }

    // The diary is longer than its feed: put back the films it left out.
    if (feed.name === "letterboxd") {
      feedItems = await withFilmHistory(feedItems, previous, {
        baselineDir: process.env.MEDIA_BASELINE_DIR,
        thumbsDir: THUMBS_DIR_URL,
      });
    }

    items.push(...feedItems);
    succeeded += 1;
    console.log(`refresh-media: ${feed.name}: ok, ${feedItems.length} item(s)`);
  }

  if (process.env.MEDIA_REPORT) {
    await writeFile(process.env.MEDIA_REPORT, JSON.stringify(outcomes));
  }

  const videos = await handEnteredVideos();
  const unconfigured = carriedUnconfigured(previous, [
    ...feeds.map((feed) => feed.name),
    ...(videos ? ["youtube"] : []),
  ]);
  if (unconfigured.length > 0) {
    items.push(...unconfigured);
    const sources = [...new Set(unconfigured.map((item) => item.source))];
    console.log(
      `refresh-media: ${sources.join(", ")}: not configured this run, ` +
        `keeping ${unconfigured.length} item(s) from the previous snapshot`,
    );
  }

  items.push(...(videos ?? []));

  if (succeeded === 0) {
    console.warn(
      "refresh-media: every feed tried this run failed; " +
        "leaving live.json's items untouched.",
    );
    return;
  }

  const deduped = [...new Map(items.map((item) => [item.id, item])).values()];
  const next = await settleItems(previous, deduped);
  const { thumbs, sized } = next;
  if (next.unchanged) {
    console.log(
      `refresh-media: unchanged — ${next.items.length} item(s) from ` +
        `${succeeded}/${feeds.length} feed(s) match the previous snapshot; ` +
        "leaving src/lib/media/live.json's items untouched.",
    );
    return;
  }
  const written = {
    items: next.items,
    generatedAt: new Date().toISOString(),
    // Undefined, and so not written, until a paid lane has first been tried.
    anyapiAttempts: snapshot.anyapiAttempts,
  };
  await writeFile(LIVE_JSON_URL, `${JSON.stringify(written, null, 2)}\n`);
  console.log(
    `refresh-media: wrote ${next.items.length} item(s) from ` +
      `${succeeded}/${feeds.length} feed(s) to src/lib/media/live.json ` +
      `(${thumbs.mirrored} thumb(s) mirrored${thumbs.kept ? `, ${thumbs.kept} remote` : ""}; ` +
      `${sized.sized} right-sized, ${sized.written} new)`,
  );
}

/**
 * Right-sizes the thumbnails the snapshot on disk already mirrors, without
 * asking any feed. `generatedAt` and `anyapiAttempts` are left alone: nothing
 * was fetched.
 */
async function rightSizeOnly() {
  let snapshot;
  try {
    snapshot = JSON.parse(await readFile(LIVE_JSON_URL, "utf8"));
  } catch {
    snapshot = undefined;
  }
  const previous = Array.isArray(snapshot?.items) ? snapshot.items : [];
  if (previous.length === 0) {
    console.log("refresh-media: no snapshot items on disk; nothing to right-size.");
    return;
  }
  const { items, sized, unchanged } = await settleItems(previous, previous, {
    mirror: false,
  });
  if (unchanged) {
    console.log(
      `refresh-media: right-size only — ${sized.sized} of ${items.length} ` +
        "item(s) already point at right-sized thumbs; live.json untouched.",
    );
    return;
  }
  await writeFile(
    LIVE_JSON_URL,
    `${JSON.stringify({ ...snapshot, items }, null, 2)}\n`,
  );
  console.log(
    `refresh-media: right-size only — ${sized.sized} item(s) point at ` +
      `right-sized thumbs (${sized.written} new); wrote src/lib/media/live.json.`,
  );
}

// Exit 0 always: a failed refresh must never fail the cron job or a build.
const run = process.argv.includes("--right-size-only") ? rightSizeOnly : main;
run().catch((error) => {
  console.warn(
    `refresh-media: unexpected failure (${error?.message ?? error})`,
  );
});
