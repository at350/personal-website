# Library refresh

The library restocks itself. `.github/workflows/refresh-media.yml` runs
**every two hours**: it reads each configured feed, mirrors every remote image
into `public/media/thumbs/`, and publishes a new `src/lib/media/live.json`
when the items actually changed (the `generatedAt` stamp alone never counts;
the one other thing worth publishing is that a paid lane was tried, below).
A film logged on [letterboxd.com/alantai](https://letterboxd.com/alantai/)
is on the site within one cycle, and it needs no configuring at all — the
username lives in `scripts/lib/sources.mjs` as `DEFAULT_LETTERBOXD_USER`.
Books work the same way: the Goodreads lane reads both the **read** and
**currently-reading** shelves of
[goodreads.com/user/show/169946288-alan-tai](https://www.goodreads.com/user/show/169946288-alan-tai)
from its public shelf widget on the same two-hour clock — no key, the numeric id lives
beside the letterboxd username as `DEFAULT_GOODREADS_USER_ID` — and an
open book lands with a **READING** mark until it moves to the read shelf.
The X and LinkedIn lanes cost money per call, so they ride a slower clock;
see [Social posts](#social-posts) below.

**Oversized pictures get a right-sized sibling.** Feeds hand over photos far
larger than a plate can show — a 2040-px LinkedIn picture lands in a box
166 CSS px wide — and the desktop book downloads every page's images soon
after it opens. After mirroring, the script writes a 640-px WebP beside any image
wider than that (`<hash>.w640.webp` next to `<hash>.jpg`) and points the item
at it. 640 px is the plate's largest footprint on any display measured, so
nothing is ever upscaled; images already within it (letterboxd posters,
Goodreads covers) are left exactly as they are, and every original stays on
disk. A sibling is written once and never rewritten, so a `sharp` upgrade
cannot churn the published snapshot; it is remade only when its source
changes. No item is ever published pointing at a file that is not there: a
sibling that has gone missing falls back to its original, and a picture with
nothing left behind it is dropped from its item, with a warning, until the
feed hands it over again (never, for a film older than its feed).
A picture whose host does not answer leaves its item on the one already
published.
`npm run refresh-media -- --right-size-only` does
just these steps for the snapshot on disk, asking no feed — that is how
`main`'s baseline gets its siblings. The rules live in
`scripts/lib/right-size.mjs`.

The snapshot never lands on `main`. It lives on the **`media-snapshot`**
branch as a single commit with no parent that holds only `live.json` and
`public/media/thumbs/`; every changed refresh force-replaces that commit, so
the branch is always one commit deep and `main`'s log stays a log of real
work. `main` keeps a baseline copy of both paths so local dev and the tests
work with no network — refreshed **only by hand**, when it drifts far enough
to matter: `npm run refresh-media`, then commit. To read what the site is
actually serving:

```bash
git fetch origin media-snapshot && git show FETCH_HEAD:src/lib/media/live.json
```

Five details in that workflow are load-bearing:

- **Both workflows overlay the branch before anything else.**
  `.github/actions/overlay-media-snapshot` fetches `media-snapshot` (falling
  back to `main`'s baseline until the first refresh creates it) and checks
  the two paths out over the checkout. `refresh-media.yml` does it so
  carry-forward and change detection start from the live snapshot rather
  than the stale baseline; `deploy.yml` does it so the build ships what the
  last refresh found. One shared action means the two cannot drift.
- **The job that installs packages cannot write.** `refresh` runs `npm ci`
  and the script with a read-only token and hands its files over; `publish`
  holds the write access and installs nothing. Keep new steps on their side
  of that line.
- **It dispatches the deploy itself.** A push authenticated with
  `GITHUB_TOKEN` deliberately does not start another workflow run — and
  `deploy.yml` only watches `main`, which the snapshot never touches.
  `workflow_dispatch` is the documented exception, so the publish job calls
  it explicitly after a changed publish. Remove that step and the snapshots
  keep landing while the published site quietly stops changing.
- **A feed that fails keeps its last-known items.** `refresh-media.mjs`
  carries a failed feed's contribution forward from the previous snapshot
  (and treats a `200` that yields zero items as a failure, since that is
  nearly always an error page rather than an emptied diary). Without it, one
  letterboxd hiccup while another feed succeeded would drop every film and
  delete every mirrored poster. A source with no feed configured is carried
  the same way, and since CI reads the previous snapshot from the
  `media-snapshot` branch — not from `main` — editing `main`'s `live.json`
  cannot retire one. To retire a source, delete the branch
  (`git push origin --delete media-snapshot`); the overlay's missing-branch
  fallback then rebuilds from `main`'s baseline on the next refresh.
- **The film log is longer than its feed.** Letterboxd's RSS holds only the
  newest diary entries: fifty of them once, ten now. What it returns is laid
  over the films already published (`scripts/lib/film-history.mjs`): the feed
  wins for every film in it, films from before its oldest entry stay, and one
  the feed should show but does not was deleted on Letterboxd and goes.
  Nothing limits how many are kept. The films lost before this rule existed
  are recovered from `main`'s baseline, which the workflow sets aside before
  the overlay and names in `MEDIA_BASELINE_DIR`. Only films older than both
  the feed and the live snapshot come back that way, so a film deleted on
  Letterboxd is not revived later.

**To retire a film on purpose**, delete it on Letterboxd if it is still among
the entries in the feed; it leaves the site within one cycle. The feed cannot
report an older one, so that takes both copies. Bring `main`'s baseline up to
the live snapshot first, or the films logged since it was last refreshed go too:

```bash
git fetch origin media-snapshot
git restore --source=FETCH_HEAD --staged --worktree src/lib/media/live.json public/media/thumbs
```

Then delete the film's entry from `live.json` and its poster from
`public/media/thumbs/`, commit, delete the branch
(`git push origin --delete media-snapshot`), and push `main`: the deploy that
push starts builds from the edited baseline.

Run it by hand with `npm run refresh-media`, or from the Actions tab. Optional
repo secrets, none required:

| Secret | Purpose |
|---|---|
| `LETTERBOXD_USER` | Point the film log at a different account (films already in the snapshot and in `main`'s baseline stay, so clear them from both first) |
| `GOODREADS_USER_ID` | Point the bookshelf at a different Goodreads account (the numeric id from its profile URL) |
| `SUBSTACK_RSS_URL` | Substack feed URL once the newsletter exists |
| `ANYAPI_KEY` | Recent X **and** LinkedIn posts via [AnyAPI](https://getanyapi.com) — one key, both lanes |
| `X_HANDLE` | Point the X feed at a different handle (defaults to `DEFAULT_X_HANDLE`) |
| `LINKEDIN_PROFILE_URL` | Point the LinkedIn feed at a different profile (defaults to `DEFAULT_LINKEDIN_URL`) |
| `X_BEARER_TOKEN` + `X_USER_ID` | Recent posts via X's own API — fallback, only read when `ANYAPI_KEY` is unset |

## Social posts

One `ANYAPI_KEY` lights up both social lanes without an X developer plan:
`twitter.user_posts` for the X account's Posts tab, and
`linkedin.profile_posts_full` for the LinkedIn profile. Both land in the
library as `post` items, so the **POSTS** chip shows them together.

Neither is free, and unlike letterboxd's RSS they bill per call — X $0.00025
and LinkedIn $0.004, as quoted in December 2026. Since
neither account posts more than a few times a week, refetching them on all
twelve of the day's cycles would spend ~$1.50 a month re-reading identical data.
**They refresh twice a week instead** and carry their items forward untouched
on every other cycle, which costs about **4¢ a month** for the pair.
Each call also carries a ceiling (`max_cost_usd`: 0.1¢ for X, 1¢ for LinkedIn),
so the slots can never add up to more than about 10¢ a month. AnyAPI skips any
source dearer than that and refuses the call, unbilled, if none is left; the
posts then stay as they were until the next slot.
Letterboxd keeps its two-hour cadence.

A slot opens on Monday and Thursday at 06:00 UTC, and the first run to arrive
after it does the fetching, however late: GitHub starts scheduled runs when it
likes and drops most of them, so a lane that waited for one particular hour
would go weeks without a refresh. Each lane gets **one attempt per slot**,
whatever comes of it. The time is written to `anyapiAttempts` in `live.json`
before the call is made, so a failure or an empty answer keeps the previous
posts and waits for the next slot rather than paying again two hours later.
Saving that time is a change to the snapshot, so a slot with nothing new still
publishes once. The record travels on the `media-snapshot` branch: delete the
branch, or run the workflow from another one, and the next run on `main` may
pay for a slot again. `ANYAPI_ALWAYS=1` forces a fetch, which is what a manual
run wants, and counts as the slot's attempt:

```bash
ANYAPI_KEY=... ANYAPI_ALWAYS=1 npm run refresh-media
```

From the Actions tab, run **refresh media** and tick **force_social** for the
same effect — otherwise a manual run still honours the twice-weekly slots, and
once a slot has had its attempt the two social lanes just carry forward.

Neither lane republishes anyone else's words. An X repost (`RT @…`) is
dropped outright, and a LinkedIn quote post keeps only the author's own
`text` — never the `repostText` of whoever was quoted. The t.co shortlink X
appends for attached media is stripped, since left in it becomes the
headline; that rule is applied to X alone, because a trailing shortlink in a
LinkedIn post is something the author actually typed. A post's first image (or
a video's poster frame) arrives in the same answer as its text, on both lanes,
and is mirrored into `public/media/thumbs/` like any other. An X answer that
leaves the media out keeps the pictures already published.

Only ever one feed is registered under the name `x`: AnyAPI when the key is
present, X's own API otherwise. The name doubles as the `source` its items
carry and carry-forward reclaims a failed feed by matching it, so a second
`x` would double-count every post and restore the wrong half after a failure.
