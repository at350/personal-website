# Adding to the issue

Where the words and pictures live, and what follows from each entry.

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
  files. Each one can be lifted off the page, so keep its text sharp at
  1600px wide. Keep it to two or three plain paragraphs and let the pictures lead.
- **Media library** — `src/lib/media/`: a verified seed merged with
  `live.json`, refreshed by `npm run refresh-media` (see [Library refresh](library-refresh.md)). Film plates
  print the date the film was watched rather than the date the diary entry was
  posted, star the member rating, mark a rewatch, and carry the review copy
  when the entry has any. Videos are entered by hand in `videos.json`, with
  the address of their picture; the refresh copies the picture here, so a
  visitor's browser asks YouTube for nothing.
- **Editorial art** — generated concept still lifes live in
  `public/images/editorial/` and `public/images/projects/editorial/`. Their
  reproducible prompt set is in `docs/assets/editorial-image-prompts.md`.
