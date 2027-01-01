# AGENTS.md

## Cursor Cloud specific instructions

This repository is a single-service, client-only Vite + React + TypeScript site
(Alan Tai, Issue No. 01) — an interactive WebGL "book". There is no backend,
database, or Docker; everything runs in the browser off the Vite dev server.

Standard commands are documented in `README.md` and `package.json` `scripts`.
Use those as the source of truth:

- `npm run dev` — dev server at http://localhost:5173 (the one service to run)
- `npm run lint` — ESLint
- `npm test` — Vitest (jsdom); tests live under `tests/`
- `npm run build` — `tsc -b` type-check + Vite bundle + Vite SSR bundle +
  `scripts/prerender.mjs` (static HTML per route, rss.xml, sitemap.xml)

Non-obvious notes:

- Installing runs no scripts (`ignore-scripts` in `.npmrc`), so a hijacked
  package cannot run code just by being installed. A package that needs its
  install script would arrive broken; `tests/packages.test.ts` fails on one.
- `vite.config.ts` runs `scripts/patch-html-to-image.mjs`, which patches the
  pinned `html-to-image@1.11.13` to preserve exact font metrics. It runs with
  dev, build and tests and is idempotent; a plain `npm install` is all that's
  needed to refresh dependencies. If `html-to-image` is ever bumped, that script
  throws on purpose until the patch is reviewed.
- `npm install` prints an `EBADENGINE` warning because `react-router` requests
  Node `>=22.22.0` while the image ships Node `v22.14.0`. This is only a warning;
  install, lint, test, build, and the dev server all work fine.
- The book opens once the faces it opens on are captured, well under a second
  on a production build; the dev server serves unbundled modules, so allow a
  few seconds there. The other pages are captured behind it while it rests: a
  turn that needs one sooner waits for it. Turn pages with the Right/Left Arrow keys
  (Home/End jump to either cover; `?` opens the keys sheet) or by dragging
  horizontally across the book.
- `npm run bench` (`scripts/bench/`) benchmarks a production build in full
  Chrome for Testing, which must be installed once (see
  `docs/performance.md`). Measure before and after any change to
  `src/book3d/` hot paths; the solver, render gate, and capture selection carry pixel/bit
  invariants their tests pin.
- `npm run refresh-media` pulls the letterboxd film log and both Goodreads
  shelves (read and currently-reading) with no configuration — the account
  and the numeric user id are baked into the script — and needs network
  access; the substack, X, and LinkedIn lanes stay off until their optional
  secrets are set (see `docs/library-refresh.md`).
  The GitHub workflow runs it every two hours, force-publishes a changed
  snapshot as one parentless commit on the `media-snapshot` branch (never to
  `main`), and then dispatches `deploy.yml` itself, because a `GITHUB_TOKEN`
  push cannot trigger another workflow. Both workflows overlay that branch
  onto the checkout first via `.github/actions/overlay-media-snapshot`. The
  `live.json` and `public/media/thumbs/` on `main` are an offline baseline,
  refreshed only by hand; do not expect them to match the live site. Because
  CI reads the previous snapshot from that branch, a source's items cannot be
  retired by editing `main`'s `live.json` — delete the branch instead
  (`git push origin --delete media-snapshot`) and the next refresh rebuilds
  from `main`'s baseline. Films are the one lane kept past what their feed
  returns: letterboxd's RSS holds only the newest ten, so older films stay in
  the snapshot (`scripts/lib/film-history.mjs`), and a missing one older than
  everything in it is recovered from `main`'s baseline.
  `docs/library-refresh.md` says how to retire one.
- Pictures wider than their slot can show get a right-sized WebP sibling and
  the original stays beside it: `<hash>.w640.webp` for media thumbnails
  (written by `refresh-media`, or `npm run refresh-media -- --right-size-only`
  for the baseline on `main` with no network), `<name>.w480.webp` /
  `.w720.webp` for the project artwork shown only as an opener tile
  (`node scripts/right-size-project-tiles.mjs` reads the projects from
  `content.ts`, makes what is missing and says which file each should point
  at; add `--force` after replacing an artwork file. Until `content.ts`
  agrees with it, `tests/rightSizedAssets.test.ts` fails). A sibling is
  never rewritten once it exists. `sharp` does the resizing and ships a
  prebuilt binary, so a plain `npm install` covers it. To check a change to
  the pictures, run `scripts/bench/image-audit.mjs` (bytes and sizes) and
  `scripts/bench/image-parity.mjs` (before/after crops from two dev servers)
  and look at the crops; a resize legitimately scores under 0.99 there.
