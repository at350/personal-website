# ALAN TAI / Issue No. 01

Alan Tai's personal site as one printed object: a stark white void, a bound
issue you can drag, flick, and keyboard through. Every spread is live,
art-directed HTML: the resume keeps its margin notes, the library restocks
itself, the colophon tells the truth.

## Run

```bash
npm install        # Node 26, the version in .nvmrc
npm run dev        # http://localhost:5173
```

```bash
npm run build      # type-checks, bundles, prerenders every route, writes rss.xml + sitemap.xml
npm test           # engine, folio math, content schemas, media normalizers
npm run test:browser  # every page of the build in Chrome: errors, layout, accessibility
npm run test:size     # the build against its size limits (scripts/size-limits.mjs)
npm run lint
```

## How it's bound

- **Book** — `src/book3d/`: a WebGL book built on three.js via
  `@react-three/fiber`. Pages are meshes with real thickness
  and a 28-by-16 constrained Verlet/PBD sheet (`paperPhysics.ts`). Structural,
  shear, and bending resistance keep it paper-like while the recorded pointer
  height anchors the live grab, so a corner peel and mid-edge curl propagate
  differently through the whole page. One warm key light, ambient fill, contact shadow,
  and a generated paper-fiber bump map give the object its material response.
  Page faces are drawn from the real DOM spreads at the display's own pixels
  and cached (`pageTextures.tsx`). The book opens as soon as the faces it
  opens on are drawn; the rest of the 20 follow while the reader is at rest,
  nearest first, and a turn that needs one sooner asks for it. At rest the
  flat spread swaps to a perfectly aligned live DOM overlay, so every page
  stays a fully interactive website. The overlay pre-renders a turn's destination during the
  flight and only appears once its images are decoded (`overlayReadiness.ts`),
  so landing never flashes unloaded content over the finished texture.
- **Engine** — `src/magazine/engine.ts`: a pure state machine drives turns;
  drag maps the pointer to leaf angle and releases into a critically damped
  spring. Reduced-motion and small screens get the stacked **reader**
  instead — same components, same folios.
- **Issue map** — `src/magazine/folio.ts` is the flatplan: spreads, routes,
  and real page numbers derive from one table. Cover lines and TOC entries
  flip to the folio they print.
- **Spreads** — `src/spreads/*`, one component per spread, all content from
  `src/lib/content.ts` (verified — no invented facts).
- **Project files** — add a project once in the `projects` collection in
  `src/lib/content.ts`; the count, expandable archive, and technology marks all
  update from that entry. Include its full
  `detail`, stack, optional image/links, and set `featureOrder` only when it
  should occupy one of the two editorial feature pages. A project without
  `featureOrder` shows its artwork only as a small opener tile, so its `image`
  points at a right-sized sibling (`arrival-study.w480.webp`). To get there,
  point `image` at the original, run `node scripts/right-size-project-tiles.mjs`,
  and put the file it names in its place; after replacing an artwork file, run
  it with `--force`. A test fails, and holds the deploy, until the two agree.
  Brand marks resolve in
  `src/lib/technology-icons.ts`; uncatalogued tools and methods receive a
  monochrome typographic mark automatically.
- **Case studies** — the long version of a project, on its own page at
  `/projects/<id>`. Add an entry to `src/lib/case-studies.ts` with the
  project's `id`; the route, the printed page, the sitemap line, and the link
  in the project file follow from it. Screenshots go in
  `public/images/projects/case/`, and a test holds their declared sizes to the
  files. Keep it to two or three plain paragraphs and let the pictures lead.
- **Media library** — `src/lib/media/`: a verified seed merged with
  `live.json`, refreshed by `npm run refresh-media` (see below). Film plates
  print the date the film was watched rather than the date the diary entry was
  posted, star the member rating, mark a rewatch, and carry the review copy
  when the entry has any. Videos are entered by hand in `videos.json`, with
  the address of their picture; the refresh copies the picture here, so a
  visitor's browser asks YouTube for nothing.
- **Editorial art** — generated concept still lifes live in
  `public/images/editorial/` and `public/images/projects/editorial/`. Their
  reproducible prompt set is in `docs/assets/editorial-image-prompts.md`.

## How it loads

The first thing a visitor sees should wait for nothing it does not use. The
order is part of the design, and each step below is what keeps the next one
short.

- **The HTML picks the view.** A small script in `<head>` (`src/boot.ts`,
  pressed into the page by `scripts/boot-plugin.mjs`) works out which of the
  three views the visitor gets, from the same code the app uses, and requests
  that view's chunks at once. `src/prerender/openingFiles.tsx` lists the
  fonts and pictures each route opens on, so they are on their way before the
  stylesheet has arrived.
- **A phone reads before the app has arrived.** Every route's HTML carries its
  opening page, printed exactly as the app will draw it (`src/single/firstPage.ts`).
  It travels as the text of a `<script type="text/plain">`: a phone unpacks it
  while the HTML is still arriving, and everyone else, search engines included,
  sees one page and not two. The app lays its own copy under it, takes over the
  reader's scroll position and keyboard focus, and then takes the printed one
  away. `/library` has none: its wall depends on the size of the screen.
- **The book opens on what it shows.** One or two page faces are drawn, the
  canvas mounts, and the book is ready. The other faces follow while it rests,
  nearest first and one at a time (`warmFaces` in `pageTextures.tsx`). A turn,
  Ignite, or Drift asks for the faces it needs and starts when they are there.
  A face that had to be drawn without a font or a picture, because the
  connection dropped, is shown as it is and tried again, three times in all.
- **Faces are drawn the short way.** `src/book3d/faceRaster.ts` puts the page's
  own markup and stylesheets into an SVG image and lets the browser lay it out,
  several times faster than `html-to-image`, which copies computed styles one
  element at a time. Safari would draw such an image before its fonts are in,
  so there each font goes through a small image of its own first. If any of
  this fails, or a browser extension has restyled the page with rules a script
  cannot read, the book falls back to `html-to-image`, which loads only then.
- **There is always something to read.** Without WebGL, or when the book's own
  code cannot be loaded, the visitor gets the stacked reader (`BookBoundary` in
  `src/App.tsx`).
- **The bundle holds what is drawn.** The entry is one script and one
  stylesheet. `src/book3d/threeCatalogue.ts` names the three.js elements the
  book uses, so the rest of the library drops out (a new element in the scene's
  JSX must be added there; a test says so). The media library is validated and
  merged once, at build time (`scripts/media-library-plugin.mjs`).
  The area light's lookup tables are repacked from three's at build time
  (`scripts/light-tables-plugin.mjs`): 21 KB compressed, where three's own text
  is 100 KB. They arrive after the book has opened; paper that moves sooner
  waits for them, three seconds at most.

## Library refresh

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

### Social posts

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

## Performance

`scripts/bench/` benchmarks the production build the way a visitor meets
it. It drives full **Chrome for Testing** headless (real GPU WebGL; the
`chrome-headless-shell` build falls back to software and must not be used)
through scripted scenarios, serving `dist/` gzipped and cacheable like
GitHub Pages, from a cold browser profile every run. Install the browser once:

```bash
npx @puppeteer/browsers install chrome@stable --path ~/.cache/puppeteer
# or point CHROME_PATH at any Chrome/Chromium executable
```

```bash
npm run build
npm run bench -- --label mine --runs 3 --cpu 1,4     # → bench-results/mine.json
node scripts/bench/summarize.mjs bench-results/mine.json
```

| Scenario | What it measures |
|---|---|
| `load` | cold load of `/`: FCP, LCP, when the book opens, when all 20 pages are drawn, blocking time, bytes |
| `early` | four arrow turns the moment the book opens, while the other pages are still being drawn |
| `idle` | the flat book at rest under the live DOM, then the breathing display pose: canvas redraws/s, renderer and GPU-process CPU |
| `turns`, `riffle`, `drag` | six arrow turns, End/Home jumps, three fore-edge drags: frame p95/p99, janky frames, main-thread ms per frame |
| `ignite`, `drift` | eight seconds of each mode under a moving pointer (drift also times the landing) |
| `mobile` | the 390×844 touch reader's load |

`--cpu 4` throttles the renderer to approximate a mid-range laptop; most of
the regressions worth catching only show there.

**Comparing two builds.** Build each into its own folder, then run an
interleaved A/B, which alternates which build goes first each round so the
machine's drift lands on both sides:

```bash
npm run bench:ab -- ../baseline-dist dist --rounds 3
```

**On each pull request**, the `speed` job opens main and the change on a slow
phone line (`scripts/load-compare.mjs`) and fails when a first paint, a largest
paint or the app's start is more than 5% and 100 ms later. It needs no
graphics card, so it says nothing about the book's own drawing.

**Pictures.** `node scripts/bench/image-audit.mjs` lists every image the
book downloads for its 20 pages, with its bytes, its slot, and its `fill`: how
its pixels compare with the slot's largest footprint. Over 2× wants a
right-sized sibling; under 1× is upscaled on the largest displays.
`scripts/bench/image-parity.mjs` compares the pictures of two checkouts as the
site draws them — the book's own textures and the resting page — and writes
before/after crops with an SSIM score for each. Read the crops: a re-encode
should score 0.99 and up, but a resize will not, because Chrome and Firefox
shrink a large image with a cheap filter and a right-sized file comes out
smoother (jagged lettering scores 0.8 against its smooth self).

**Captured pages.** While paper moves, the book shows a picture of each page,
so the picture has to match the live page or the change-over shows.
`node scripts/bench/page-parity.mjs` compares all 20 with the pages they stand
in for, in Chrome or with `--engine webkit` / `firefox`, and writes a
live / captured / difference sheet for each. It fails when the book had to fall
back to `html-to-image`. Run it after changing `faceRaster.ts`, or after
styling a page in a way no other page is styled.

**Finding the cause.** `scripts/bench/profile.mjs` traces one scenario and
prints the main thread's top self-time functions and event mix; profile an
unminified build (`npx vite build --minify false --outDir …`) for readable
names. Treat its attribution as a lead, not a verdict: confirm a suspected
hot spot with a direct A/B before optimizing it.

**Invariants the fast paths rely on** (each is pinned by a test):

- `src/book3d/paperPhysics.ts` is bit-identical to its pre-optimization
  version (`tests/fixtures/paperPhysicsReference.ts`,
  `tests/paperPhysicsParity.test.ts`). Physics changes update both.
- `src/book3d/renderGate.tsx` skips a WebGL draw only when nothing the draw
  reads has changed. State a draw depends on must live where the gate
  records it: object transforms and visibility, geometry and texture
  versions, material properties, shader uniforms (`material.uniforms`, or an
  injected program's `userData.<name>.uniforms`).
- `src/book3d/faceRaster.ts` draws a face from its own markup, the site's
  stylesheets, and the attributes of the elements around it. Two things do not
  come through and would need handling there: a rule that depends on the
  face's siblings, and a picture file named in a stylesheet (use an `<img>` or an
  inline `background-image`).
- `src/book3d/captureStyles.ts`, now only behind the `html-to-image` fallback,
  copies only the computed properties some author rule, inline style, or UA
  rule can set. Verify a change to it pixel-for-pixel against a full copy.

## Type

Set in **Zodiak** (Indian Type Foundry, via Fontshare), **Tanker**
(Indian Type Foundry, via Fontshare), **Newsreader** (Production Type),
**Apfel Grotezk** (Collletttivo), and **Server Mono** (Internet Development
Studio Co.). All licenses permit self-hosted web embedding; files live in
`public/fonts`.

## Paper

White `#FFFFFF`. Ink `#0E0E0C`. One red: `#D7261E`. Hairlines at 14% ink.
No gradients. The book's lighting does the shading.

## Content policy

GitHub Pages cannot send headers, so each page carries its
Content-Security-Policy in a `<meta>` that `scripts/content-policy.mjs` prints
at build time. Scripts run from this site only, and the few inline ones are
allowed by hash, worked out from the finished page. The dev server has no
policy. The browser also refuses to turn a string into HTML, except the site's
own printed pages, which go through `src/lib/ownMarkup.ts`. A new outside host (an image, an API) has to be added in that file;
`npm run test:browser` fails when the policy stops something.

## Analytics

One counter, and it keeps nothing: [Cloudflare Web
Analytics](https://developers.cloudflare.com/web-analytics/). It is free,
cookieless, and sets no client-side state at all (no cookies, no
`localStorage`), and Cloudflare does not fingerprint visitors by IP or user
agent, so there is no consent banner to draw. The colophon says "no cookies"
and means it.

The beacon is a single deferred script with a per-site token in a
`data-cf-beacon` JSON attribute. The token is public by design (it ships in
the page source), so it lives in a repository **variable**, not a secret, and
`scripts/cf-beacon-plugin.mjs` prints the tag into `<head>` of
`dist/index.html` at build time. No token, no tag: local builds and forks
ship no counter.

- **Get the token** — Cloudflare dashboard → **Analytics & Logs → Web
  Analytics → Add a site**, hostname `alantai.me` (it is not proxied, so
  choose the manual JS snippet), then copy the `token` out of the snippet
  shown under **Manage site**.
- **Set it** — `gh variable set CF_BEACON_TOKEN --body "<token>"`, then push
  or re-run the *Deploy to GitHub Pages* workflow. `deploy.yml` hands the
  variable to `npm run build` as `CF_BEACON_TOKEN`.
- **Verify locally** — `CF_BEACON_TOKEN=test npm run build && grep -c
  cloudflareinsights dist/index.html` prints `1`; without the variable it
  prints `0`. The tag is
  `<script defer src="https://static.cloudflareinsights.com/beacon.min.js"
  data-cf-beacon='{"token":"<token>","spa":true}'></script>`.
- **Verify in production** — open the network panel on alantai.me and look
  for a request to `cloudflareinsights.com` (the script) and a `POST` to
  `/cdn-cgi/rum`; the dashboard shows page views within a few minutes.
- **Routes** — the site is a single-page book, so turns are History-API
  navigations, not page loads. The beacon watches the History and Navigation
  APIs and reports each route change as its own page view; `spa` is `true` by
  default in the beacon and is written out anyway so the page source says so.
  Checked against `beacon.min.js` itself: the attribute is parsed as JSON,
  `spa` is on unless it is explicitly `false`, and the script never touches
  `document.cookie` or `localStorage`.
