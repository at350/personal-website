# The book

How the book is built, and how the page gets it in front of a visitor.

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
