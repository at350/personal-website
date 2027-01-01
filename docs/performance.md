# Performance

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
| `load` | cold load of `/`: FCP, LCP, when the book opens, when all 18 pages are drawn, blocking time, bytes |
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
book downloads for its 18 pages, with its bytes, its slot, and its `fill`: how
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
