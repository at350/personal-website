# Alan Tai, Issue No. 01

My personal site, [alantai.me](https://alantai.me), made as a printed magazine
you can pick up and page through. Drag a page by its edge, flick it, or use the
arrow keys.

[![The book open at the project files, with the right-hand page lifted halfway through a turn](docs/assets/page-turn.webp)](https://alantai.me/projects)

## How it works

The spreads are ordinary React components, and the 3D book is built around
them. While a page turns you see a picture of it, taken from the real page and
wrapped around a sheet of simulated paper. When the book comes to rest, the
live page takes the picture's place, so its links and buttons work as they do
on any website.

Phones get one page at a time. Anyone who prefers reduced motion, or whose
browser cannot draw the book, gets the same spreads in a single long page.
Every route is also printed to plain HTML when the site is built, so there is
something to read before any script has run.

```mermaid
flowchart LR
  content["Words and projects<br>src/lib/content.ts"] --> build
  feeds["Letterboxd, Goodreads,<br>X and LinkedIn"] -->|every two hours| snapshot["Library snapshot<br>media-snapshot branch"]
  snapshot --> build["Build<br>Vite, then one HTML file per route"]
  build --> pages["GitHub Pages"]
  pages --> book["3D book<br>src/book3d"]
  pages --> phone["Phone pages<br>src/single"]
  pages --> reader["Long page<br>src/routes/ReaderView.tsx"]
```

It is written in TypeScript with React, three.js and Vite. There is no server.

## Run it

```bash
npm install        # Node 26, the version in .nvmrc
npm run dev        # http://localhost:5173
```

```bash
npm run build         # type-checks, bundles and prints every route
npm test              # unit tests
npm run test:browser  # every page of the build in Chrome: errors, layout, accessibility
npm run test:size     # the build against its size limits
npm run lint
```

## Read more

- [The book](docs/book.md) covers the paper, the page turn, and how the site
  loads.
- [Adding to the issue](docs/content.md) says where projects, case studies,
  videos and pictures go.
- [Library refresh](docs/library-refresh.md) explains how films, books and posts
  arrive on their own, and what the feeds cost.
- [Performance](docs/performance.md) has the benchmarks, and the rules the fast
  paths rely on.
- [Hosting](docs/hosting.md) covers the content policy and analytics.

## Type and paper

Set in **Zodiak** and **Tanker** (Indian Type Foundry, via Fontshare),
**Newsreader** (Production Type), **Apfel Grotezk** (Collletttivo) and
**Server Mono** (Internet Development Studio Co.). All licenses permit
self-hosted web embedding. The files live in `public/fonts`, except Newsreader,
which comes from npm.

White `#FFFFFF`, ink `#0E0E0C`, one red `#D7261E`, and hairlines at 14% ink.
No gradients. The book's lighting does the shading.
