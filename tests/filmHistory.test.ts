// @vitest-environment node
import { execFile } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* Letterboxd's feed is a window onto the newest entries of the diary. These
   pin what happens at its edges: older films stay, deleted ones go, the ones
   an earlier version lost come back once, and a quiet cycle changes nothing. */

interface Film {
  id: string;
  source: string;
  title: string;
  publishedAt?: string;
  rating?: number;
  image?: { src: string; alt: string };
}
interface Merge {
  films: Film[];
  kept: number;
  deleted: number;
  recovered: Film[];
}
interface FilmHistory {
  mergeFilms: (lists: { feed: Film[]; previous: Film[]; baseline?: Film[] }) => Merge;
  withFilmHistory: (
    feed: Film[],
    previous: Film[],
    options: { baselineDir?: string; thumbsDir: URL },
  ) => Promise<Film[]>;
}

const load = async () =>
  (await import(
    /* @vite-ignore */
    pathToFileURL(join(process.cwd(), "scripts", "lib", "film-history.mjs")).href
  )) as FilmHistory;

/** Diary entry `n`, posted on day `n` of 2026 unless told otherwise. */
const day = (n: number) => new Date(Date.UTC(2026, 0, n)).toISOString();
const film = (n: number, over: Partial<Film> = {}): Film => ({
  id: `letterboxd:letterboxd-watch-${n}`,
  source: "letterboxd",
  title: `Film ${n}`,
  publishedAt: day(n),
  ...over,
});
const films = (...numbers: number[]) => numbers.map((n) => film(n));
const titles = (list: Film[]) => list.map((entry) => entry.title);
const names = (...numbers: number[]) => numbers.map((n) => `Film ${n}`);

let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "film-history-")));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

describe("a feed laid over the films already published", () => {
  it("keeps every film from before the feed's oldest entry, without limit", async () => {
    const { mergeFilms } = await load();
    const previous = Array.from({ length: 300 }, (_, i) => film(300 - i));
    const merged = mergeFilms({ feed: films(302, 301, 300, 299), previous });
    expect(merged.films).toHaveLength(302);
    expect(merged).toMatchObject({ kept: 298, deleted: 0, recovered: [] });
  });

  it("drops a film the feed should show and does not", async () => {
    const { mergeFilms } = await load();
    const merged = mergeFilms({ feed: films(9, 7, 6), previous: films(9, 8, 7, 5) });
    expect(titles(merged.films)).toEqual(names(9, 7, 6, 5));
    expect(merged).toMatchObject({ kept: 1, deleted: 1 });
  });

  it("drops the oldest entry of a full window when the feed reaches past it", async () => {
    const { mergeFilms } = await load();
    const merged = mergeFilms({ feed: films(9, 8, 6), previous: films(9, 8, 7) });
    expect(titles(merged.films)).toEqual(names(9, 8, 6));
  });

  it("lets the feed win, and takes a review as the same diary entry", async () => {
    const { mergeFilms } = await load();
    const reviewed = film(5, { id: "letterboxd:letterboxd-review-5", rating: 4 });
    const merged = mergeFilms({ feed: [film(6), reviewed], previous: films(5, 4) });
    expect(merged.films).toEqual([film(6), reviewed, film(4)]);
    // …and the other way round, when the review is taken down again.
    expect(mergeFilms({ feed: films(6, 5), previous: [reviewed] }).films).toEqual(
      films(6, 5),
    );
  });

  it("does not take an id of another kind for the same entry", async () => {
    const { mergeFilms } = await load();
    const list = film(3, { id: "letterboxd:letterboxd-list-5", title: "A list" });
    expect(mergeFilms({ feed: films(5), previous: [list] }).films).toHaveLength(2);
  });

  it("keeps a published film that has no usable date, at the end", async () => {
    const { mergeFilms } = await load();
    const undated = film(8, { publishedAt: undefined });
    const garbled = film(7, { publishedAt: "yesterday" });
    const merged = mergeFilms({ feed: films(9, 6), previous: [undated, garbled, film(5)] });
    expect(titles(merged.films)).toEqual(names(9, 6, 5, 8, 7));
  });

  it("drops and recovers nothing when the feed carries no dates", async () => {
    const { mergeFilms } = await load();
    const merged = mergeFilms({
      feed: [film(9, { publishedAt: undefined })],
      previous: films(8, 7),
      baseline: films(2, 1),
    });
    expect(titles(merged.films)).toEqual(names(8, 7, 9));
  });

  it("keeps a film posted in the same second as the feed's oldest entry", async () => {
    const { mergeFilms } = await load();
    const twin = film(5, { publishedAt: day(6) });
    expect(titles(mergeFilms({ feed: films(7, 6), previous: [twin] }).films)).toEqual(
      names(7, 6, 5),
    );
  });

  it("leaves other sources out", async () => {
    const { mergeFilms } = await load();
    const post = { ...film(1), id: "x:1", source: "x" };
    const merged = mergeFilms({ feed: films(9), previous: [post], baseline: [post] });
    expect(merged.films).toEqual(films(9));
  });

  it("gives the same list again, whatever order ties arrive in", async () => {
    const { mergeFilms } = await load();
    const tied = [4, 3, 2].map((n) => film(n, { publishedAt: day(2) }));
    const first = mergeFilms({ feed: films(9, 8), previous: tied }).films;
    expect(titles(first)).toEqual(names(9, 8, 4, 3, 2));
    const again = mergeFilms({ feed: films(8, 9), previous: [...first].reverse() });
    expect(again.films).toEqual(first);
  });
});

describe("recovery from the baseline", () => {
  it("brings back films older than the feed and the snapshot, once", async () => {
    const { mergeFilms } = await load();
    const lists = { feed: films(9, 8), baseline: films(8, 7, 6, 5) };
    const first = mergeFilms({ ...lists, previous: films(9, 8) });
    expect(titles(first.films)).toEqual(names(9, 8, 7, 6, 5));
    expect(titles(first.recovered)).toEqual(names(7, 6, 5));
    const second = mergeFilms({ ...lists, previous: first.films });
    expect(second.films).toEqual(first.films);
    expect(second.recovered).toEqual([]);
  });

  it("does not bring back a film deleted inside the feed's window", async () => {
    const { mergeFilms } = await load();
    const merged = mergeFilms({
      feed: films(9, 6),
      previous: films(9, 8, 6),
      baseline: films(8, 6, 5),
    });
    expect(titles(merged.films)).toEqual(names(9, 6, 5));
  });

  it("does not bring that film back once the window has moved past it", async () => {
    const { mergeFilms } = await load();
    const merged = mergeFilms({
      feed: films(20, 19),
      previous: films(20, 19, 9, 6, 5),
      baseline: films(8, 6, 5),
    });
    expect(titles(merged.films)).toEqual(names(20, 19, 9, 6, 5));
  });

  it("recovers into a snapshot that has no films left", async () => {
    const { mergeFilms } = await load();
    const merged = mergeFilms({ feed: films(9, 8), previous: [], baseline: films(8, 7) });
    expect(titles(merged.films)).toEqual(names(9, 8, 7));
  });

  it("leaves an undated baseline film where it is", async () => {
    const { mergeFilms } = await load();
    const undated = film(3, { publishedAt: undefined });
    expect(mergeFilms({ feed: films(9), previous: [], baseline: [undated] }).films).toEqual(
      films(9),
    );
  });

  it("copies the poster and its sibling, and leaves files already there", async () => {
    const { withFilmHistory } = await load();
    const from = join(root, "baseline", "thumbs");
    const to = join(root, "live");
    await mkdir(from, { recursive: true });
    await mkdir(to);
    for (const file of ["aaaaaaaaaaaa.jpg", "aaaaaaaaaaaa.w640.webp", "bbbbbbbbbbbb.jpg", "cccccccccccc.jpg"]) {
      await writeFile(join(from, file), "baseline");
    }
    await writeFile(join(to, "bbbbbbbbbbbb.jpg"), "live");
    const poster = (n: number, file: string) =>
      film(n, { image: { src: `/media/thumbs/${file}`, alt: "" } });
    await writeFile(
      join(root, "baseline", "live.json"),
      JSON.stringify({
        items: [
          poster(8, "cccccccccccc.jpg"), // still in the feed: nothing to copy
          poster(3, "aaaaaaaaaaaa.w640.webp"),
          poster(2, "bbbbbbbbbbbb.jpg"),
          poster(1, "dddddddddddd.jpg"), // the file is missing
        ],
      }),
    );
    vi.spyOn(console, "log").mockImplementation(() => {});
    const merged = await withFilmHistory(films(9, 8), films(9, 8), {
      baselineDir: join(root, "baseline"),
      thumbsDir: pathToFileURL(`${to}/`),
    });
    expect(titles(merged)).toEqual(names(9, 8, 3, 2, 1));
    expect((await readdir(to)).sort()).toEqual([
      "aaaaaaaaaaaa.jpg",
      "aaaaaaaaaaaa.w640.webp",
      "bbbbbbbbbbbb.jpg",
    ]);
    expect(await readFile(join(to, "bbbbbbbbbbbb.jpg"), "utf8")).toBe("live");
  });

  it("goes without when the baseline is unset, missing, or unreadable", async () => {
    const { withFilmHistory } = await load();
    vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await writeFile(join(root, "live.json"), "{ not json");
    for (const baselineDir of [undefined, "", join(root, "nowhere"), root]) {
      const merged = await withFilmHistory(films(9), films(9, 8), {
        baselineDir,
        thumbsDir: pathToFileURL(`${root}/`),
      });
      expect(titles(merged)).toEqual(names(9, 8));
    }
    expect(warn).toHaveBeenCalledTimes(2);
  });
});

/* The script itself, run as CI runs it but from a throwaway tree, with fetch
   replaced before it loads. Any address the test did not set up is refused, so
   nothing here can reach the network. */
describe("npm run refresh-media", { timeout: 60_000 }, () => {
  const run = promisify(execFile);
  const live = () => join(root, "src", "lib", "media", "live.json");
  const thumbs = (...file: string[]) => join(root, "public", "media", "thumbs", ...file);
  const baseline = (...file: string[]) => join(root, "aside", ...file);
  const exists = (path: string) => stat(path).then(() => true, () => false);

  const rss = (numbers: number[]) =>
    `<?xml version="1.0"?><rss xmlns:letterboxd="https://letterboxd.com"><channel>${numbers
      .map(
        (n) => `<item>
          <title>Film ${n}, 2020 - ★★★</title>
          <link>https://letterboxd.com/someone/film/film-${n}/</link>
          <guid isPermaLink="false">letterboxd-watch-${n}</guid>
          <pubDate>${new Date(day(n)).toUTCString()}</pubDate>
          <description><![CDATA[<p><img src="https://posters.test/${n}.png"/></p>]]></description>
        </item>`,
      )
      .join("")}</channel></rss>`;

  const refresh = async (env: Record<string, string> = {}) => {
    const { stdout, stderr } = await run(
      process.execPath,
      ["--import", "./fetch-mock.mjs", "scripts/refresh-media.mjs"],
      // Only what is named here: a key in the developer's own environment must
      // not switch a paid lane on.
      { cwd: root, env: { PATH: process.env.PATH ?? "", ...env } },
    );
    const { items } = JSON.parse(await readFile(live(), "utf8")) as { items: Film[] };
    return { output: stdout + stderr, items };
  };
  const setFeed = (body: string | null) =>
    writeFile(join(root, "feed.json"), JSON.stringify(body));

  const poster = (n: number, file: string) =>
    film(n, { image: { src: `/media/thumbs/${file}`, alt: `Poster for Film ${n}` } });
  const book: Film = {
    id: "goodreads:1",
    source: "goodreads",
    title: "A book",
    publishedAt: day(3),
  };

  beforeEach(async () => {
    await cp(join(process.cwd(), "scripts", "refresh-media.mjs"), join(root, "scripts", "refresh-media.mjs"));
    await cp(join(process.cwd(), "scripts", "lib"), join(root, "scripts", "lib"), { recursive: true });
    await symlink(await realpath(join(process.cwd(), "node_modules")), join(root, "node_modules"));
    await mkdir(join(root, "src", "lib", "media"), { recursive: true });
    await mkdir(thumbs(), { recursive: true });
    await mkdir(baseline("thumbs"), { recursive: true });

    const picture = (width: number, height: number, red: number) =>
      sharp({ create: { width, height, channels: 3, background: { r: red, g: 40, b: 90 } } });
    await picture(60, 90, 10).png().toFile(join(root, "poster.png"));
    await writeFile(
      join(root, "fetch-mock.mjs"),
      `import { readFileSync } from "node:fs";
       const file = (name) => readFileSync(new URL(name, import.meta.url));
       globalThis.fetch = async (input) => {
         const url = String(input?.url ?? input);
         const feed = JSON.parse(file("./feed.json"));
         if (url === "https://letterboxd.com/alantai/rss/" && feed !== null) {
           return new Response(feed);
         }
         if (url.startsWith("https://posters.test/")) return new Response(file("./poster.png"));
         throw new Error("refused " + url);
       };`,
    );

    // The snapshot has films 10 to 8; main's baseline still has 9 to 5. Film
    // 7's poster is wide enough to have a sibling, and film 5's is lost.
    await writeFile(thumbs("888888888888.png"), await picture(60, 90, 80).png().toBuffer());
    await writeFile(
      live(),
      JSON.stringify({ items: [...films(10, 9), poster(8, "888888888888.png"), book] }),
    );
    await picture(900, 1350, 70).jpeg().toFile(baseline("thumbs", "777777777777.jpg"));
    await picture(640, 960, 70).webp().toFile(baseline("thumbs", "777777777777.w640.webp"));
    await picture(60, 90, 60).jpeg().toFile(baseline("thumbs", "666666666666.jpg"));
    await writeFile(
      baseline("live.json"),
      JSON.stringify({
        items: [
          film(9),
          poster(8, "888888888888.png"),
          poster(7, "777777777777.w640.webp"),
          poster(6, "666666666666.jpg"),
          poster(5, "555555555555.jpg"),
        ],
      }),
    );
  });

  const filmsOf = (items: Film[]) => items.filter((item) => item.source === "letterboxd");
  const expectPicturesOnDisk = async (items: Film[]) => {
    for (const { title, image } of items) {
      if (!image) continue;
      expect(image.src, title).toMatch(/^\/media\/thumbs\//);
      expect(await exists(join(root, "public", image.src)), image.src).toBe(true);
    }
  };

  it("recovers the lost films with their posters, then settles", async () => {
    await setFeed(rss([11, 10, 9]));
    const env = { MEDIA_BASELINE_DIR: baseline() };
    const first = await refresh(env);
    expect(titles(filmsOf(first.items))).toEqual(names(11, 10, 9, 8, 7, 6, 5));
    expect(titles(first.items)).toContain("A book");
    await expectPicturesOnDisk(first.items);
    const seven = first.items.find((item) => item.title === "Film 7");
    expect(seven?.image?.src).toBe("/media/thumbs/777777777777.w640.webp");
    expect(await exists(thumbs("777777777777.jpg"))).toBe(true);
    // Its poster is gone for good: the film stays, without a broken picture.
    expect(first.items.find((item) => item.title === "Film 5")?.image).toBeUndefined();

    const before = await readFile(live(), "utf8");
    const files = (await readdir(thumbs())).sort();
    const second = await refresh(env);
    expect(second.output).toContain("refresh-media: unchanged");
    expect(await readFile(live(), "utf8")).toBe(before);
    expect((await readdir(thumbs())).sort()).toEqual(files);
  });

  it("keeps films as the window moves on, and lets a deleted one go", async () => {
    await setFeed(rss([11, 10, 9]));
    await refresh();
    await setFeed(rss([13, 12, 10]));
    const { items } = await refresh();
    expect(titles(filmsOf(items))).toEqual(names(13, 12, 10, 9, 8));
    await expectPicturesOnDisk(items);
    await setFeed(rss([13, 10, 9]));
    expect(titles(filmsOf((await refresh()).items))).toEqual(names(13, 10, 9, 8));
  });

  it("copies the pictures of the videos entered by hand", async () => {
    const list = join(root, "src", "lib", "media", "videos.json");
    const video = (n: number) => ({
      id: `library:youtube:${n}`,
      source: "youtube",
      title: `Video ${n}`,
      image: { src: `https://posters.test/video-${n}.png`, alt: `Video ${n}` },
    });
    const videosOf = (items: Film[]) => items.filter((item) => item.source === "youtube");
    await setFeed(rss([10, 9]));
    await writeFile(list, JSON.stringify([video(1), video(2)]));
    const first = videosOf((await refresh()).items);
    expect(titles(first)).toEqual(["Video 1", "Video 2"]);
    await expectPicturesOnDisk(first);
    expect((await refresh()).output).toContain("refresh-media: unchanged");

    // An unreadable list costs nothing; a video taken off it goes.
    await writeFile(list, "{ not json");
    expect(videosOf((await refresh()).items)).toEqual(first);
    await writeFile(list, JSON.stringify([video(2)]));
    expect(videosOf((await refresh()).items)).toEqual([first[1]]);
    expect(await exists(join(root, "public", first[0].image!.src))).toBe(false);
  });

  it("changes nothing when the feed fails or is not a feed", async () => {
    const before = await readFile(live(), "utf8");
    for (const body of [null, "<html><body>Just a moment</body></html>"]) {
      await setFeed(body);
      const { output } = await refresh({ MEDIA_BASELINE_DIR: baseline() });
      expect(output).toContain("letterboxd: carrying 3 item(s) forward");
      expect(await readFile(live(), "utf8")).toBe(before);
    }
  });
});
