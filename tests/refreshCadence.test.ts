// @vitest-environment node
import { execFile } from "node:child_process";
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* The X and LinkedIn lanes cost money per call. These pin both halves of the
   bargain: a slot is not missed because GitHub ran the cron late, and a slot is
   never paid for twice, whatever became of the first attempt. Nothing here
   reaches the network: main() runs in a child process whose fetch is a stub
   and whose sockets refuse to open. */

const ROOT = process.cwd();
const HOUR = 3_600_000;

interface PaidLanes {
  anyapiDue: (
    env: Record<string, string>,
    lastAttempt?: unknown,
    now?: Date,
  ) => boolean;
}

const { anyapiDue } = (await import(
  /* @vite-ignore */
  pathToFileURL(join(ROOT, "scripts", "lib", "paid-lanes.mjs")).href
)) as PaidLanes;

describe("anyapiDue", () => {
  const due = (last: unknown, now: string) => anyapiDue({}, last, new Date(now));

  it("opens a slot at 06:00 UTC on Monday and Thursday, to the minute", () => {
    // 2026-08-17 is a Monday, 2026-08-20 a Thursday.
    const thursdayBefore = "2026-08-13T06:17:00.000Z";
    expect(due(thursdayBefore, "2026-08-17T05:59:59.999Z")).toBe(false);
    expect(due(thursdayBefore, "2026-08-17T06:00:00.000Z")).toBe(true);
    const monday = "2026-08-17T06:17:00.000Z";
    expect(due(monday, "2026-08-20T05:59:59.999Z")).toBe(false);
    expect(due(monday, "2026-08-20T06:00:00.000Z")).toBe(true);
  });

  it("keeps the slot open until a run arrives, then closes it", () => {
    const last = "2026-08-13T06:17:00.000Z";
    for (const late of [
      "2026-08-17T07:00:00.000Z",
      "2026-08-18T23:40:00.000Z",
      "2026-08-20T05:30:00.000Z",
      "2026-09-30T12:00:00.000Z", // several slots missed: still one attempt
    ]) {
      expect(due(last, late)).toBe(true);
      expect(due(late, late)).toBe(false);
    }
    expect(due("2026-08-18T23:40:00.000Z", "2026-08-20T05:30:00.000Z")).toBe(false);
  });

  it("counts an attempt made as the slot opens toward that slot", () => {
    const opening = "2026-08-17T06:00:00.000Z";
    expect(due(opening, "2026-08-17T08:17:00.000Z")).toBe(false);
  });

  it("crosses a month and a year on the way back to its slot", () => {
    // 2027-01-01 is a Friday; its slot opened on Thursday 2026-12-31.
    expect(due("2026-12-31T05:59:00.000Z", "2027-01-01T00:10:00.000Z")).toBe(true);
    expect(due("2026-12-31T06:00:00.000Z", "2027-01-01T00:10:00.000Z")).toBe(false);
  });

  it("is due when no attempt can be read, or it claims to be in the future", () => {
    const now = "2026-08-18T12:00:00.000Z";
    for (const bad of [undefined, null, "", "not a date", 1787008275, {}, []]) {
      expect(due(bad, now)).toBe(true);
    }
    expect(due("2099-01-01T00:00:00.000Z", now)).toBe(true);
  });
});

/** Every scheduled run GitHub started from 2026-09-03 to 2026-12-23, UTC. */
const REAL_RUNS = `
  09-03 2103, 09-04 0007 0435 1119 1622 2046,
  09-05 0007 0431 1036 1515 1819 2203 2354, 09-06 0440 1058 1528 1818 2207 2355,
  09-07 0443 1234 1844 2250, 09-08 0438 1120 1639 2110,
  09-09 0015 0450 1124 1639 2056, 09-10 0015 0451 1120 1625 2052,
  09-11 0011 0442 1122 1629 2058, 09-12 0019 0710 1211 1532 1824 2218,
  09-13 0449 1153 1618 2051, 09-14 0013 0459 1249 1922 2308,
  09-15 0455 1145 1700 2122, 09-16 0021 0742 1330 1812 2119,
  09-17 0032 0740 1328 1815 2127, 09-18 0020 0724 1258 1741 2054,
  09-19 0021 0720 1230 1717 2041, 09-20 0009 0454 1125 1607 1848 2226,
  09-21 0457 1250 1928 2317, 09-22 0457 1140 1658 2120,
  09-23 0034 0746 1339 1824 2257, 09-24 0452 1147 1712 2131,
  09-25 0033 0750 1348 1837 2318, 09-26 0459 1126 1624 2111,
  09-27 0037 0811 1359 1825 2303, 09-28 0525 1357 2033, 09-29 0158 0832 1631 2216,
  09-30 0119 0835 1624 2217, 10-01 0556 1317 1932 2353, 10-02 0539 1236 1920 2347,
  10-03 0520 1140 1618 2117, 10-04 0038 0827 1522 1938 2311, 10-05 0542 1442 2238,
  10-06 0622 1512 2059, 10-07 0133 0840 1725 2305, 10-08 0606 1331 1957,
  10-09 0023 0906 1659 2239, 10-10 0554 1233 1836 2334, 10-11 0548 1252 1855 2340,
  10-12 0559 1527 2259, 10-13 0647 1559 2115, 10-14 0113 0739 1344 1838 2315,
  10-15 0441 1130 1702 2123, 10-16 0025 0711 1315 1804 2110,
  10-17 0029 0658 1211 1536 1831 2220, 10-18 0435 1107 1552 1838 2225,
  10-19 0442 1318 1957 2343, 10-20 0452 1138 1708 2138,
  10-21 0037 0740 1348 1839 2320, 10-22 0448 1154 1711 2136,
  10-23 0040 0733 1327 1822 2309, 10-24 0438 1102 1558 1847 2228,
  10-25 0442 1131 1622 2051, 10-26 0023 0748 1512 2101, 10-27 0128 0753 1432 2042,
  10-28 0123 0834 1638 2236, 10-29 0549 1303 1938 2357, 10-30 0550 1257 1923 2347,
  10-31 0543 1232 1834 2324, 11-01 0607 1326 1856 2336, 11-02 0606 1555 2331,
  11-03 0649 1615 2149, 11-04 0220 1209 1945, 11-05 0054 0929 1801 2338,
  11-06 0648 1555 2129, 11-07 0156 0848 1627 2151, 11-08 0126 0859 1640 2206,
  11-09 0143 0949 2044, 11-10 0407 1239 2049, 11-11 0156 0926 1753,
  11-12 0044 0951 1819, 11-13 0105 0932 1744 2335, 11-14 0624 1505 2043,
  11-15 0156 0927 1712 2249, 11-16 0631 1834, 11-17 0255 1328 2225, 11-18 0729 1716,
  11-19 0023 1022 2038, 11-20 0317 1254 2149, 11-21 0313 1240 2031,
  11-22 0214 0951 1750 2336, 11-23 0740 2015, 11-24 0449 1746, 11-25 0230 1423,
  11-26 0021 1055 2133, 11-27 0415 1357 2243, 11-28 0750 1654 2341, 11-29 0729 1656,
  11-30 0018 1136, 12-01 0206 1918, 12-02 1606, 12-03 1810, 12-04 0940 1904,
  12-05 0226 1321 2154, 12-06 0315 1330 2153, 12-07 0330 1524, 12-08 0502 1829,
  12-09 0447 2101, 12-10 1024, 12-11 0552 2332, 12-12 1449, 12-13 0625 2348,
  12-14 1408, 12-15 1127, 12-16 0557 1715, 12-17 0006 0553 1308 1901 2338,
  12-18 0525 1247 1855 2342, 12-19 0514 1210 1706 2119,
  12-20 0058 0811 1433 2005 2334, 12-21 0542 1525 2301, 12-22 0644 1553 2128,
  12-23 0221
`
  .trim()
  .split(/,\s+/)
  .flatMap((entry) => {
    const [day, ...times] = entry.split(" ");
    return times.map(
      (time) => new Date(`2026-${day}T${time.slice(0, 2)}:${time.slice(2)}:00Z`),
    );
  });

describe("the cadence against the runs GitHub really delivered", () => {
  /** Every Monday and Thursday 06:00 UTC, listed without the script's help. */
  const slotsWithin = (first: Date, last: Date) => {
    const slots: Date[] = [];
    for (let t = Date.UTC(2026, 8, 3, 6); t <= last.getTime(); t += 24 * HOUR) {
      const slot = new Date(t);
      if ([1, 4].includes(slot.getUTCDay()) && slot >= first) slots.push(slot);
    }
    return slots;
  };
  const first = REAL_RUNS[0]!;
  const last = REAL_RUNS[REAL_RUNS.length - 1]!;

  it("makes one attempt in every slot that had a run, and never a second", () => {
    expect(REAL_RUNS).toHaveLength(400);
    // The lane had been tried before this history starts, in the slot that
    // opened that same morning.
    let attempted = "2026-09-03T06:31:00.000Z";
    const attempts: Date[] = [];
    for (const run of REAL_RUNS) {
      if (!anyapiDue({}, attempted, run)) continue;
      attempts.push(run);
      attempted = run.toISOString();
    }

    const slots = slotsWithin(first, last);
    const perSlot = slots.map((slot, i) => {
      const next = slots[i + 1] ?? new Date(8.64e15);
      const inSlot = (run: Date) => run >= slot && run < next;
      return {
        runs: REAL_RUNS.filter(inSlot).length,
        attempts: attempts.filter(inSlot),
        firstRun: REAL_RUNS.find(inSlot),
      };
    });
    expect(slots).toHaveLength(31);
    for (const slot of perSlot) {
      expect(slot.attempts).toEqual(slot.runs > 0 ? [slot.firstRun] : []);
    }
    expect(attempts).toHaveLength(31);
  });

  it("where the gate it replaces, which wanted hour 6 itself, managed three", () => {
    const old = REAL_RUNS.filter(
      (run) => [1, 4].includes(run.getUTCDay()) && run.getUTCHours() === 6,
    );
    expect(old.map((run) => run.toISOString().slice(0, 16))).toEqual([
      "2026-10-08T06:06",
      "2026-11-02T06:06",
      "2026-11-16T06:31",
    ]);
  });
});

/* --- main(), end to end ---------------------------------------------------- */

// The ceiling is part of the address: a call without one fails these tests.
const X_URL =
  "https://api.getanyapi.com/v1/run/twitter.user_posts?max_cost_usd=0.001";
const LINKEDIN_URL =
  "https://api.getanyapi.com/v1/run/linkedin.profile_posts_full?max_cost_usd=0.01";
const DIRECT_X_URL = "https://api.x.com/";

type Answer = { status?: number; body?: string };
type Answers = Record<string, Answer>;

const fixture = (name: string): string =>
  readFileSync(join(ROOT, "tests", "fixtures", name), "utf8");

const film = (id: string, title: string) => `
  <item>
    <title>${title}, 2023 - ★★★★</title>
    <link>https://letterboxd.com/alantai/film/${id}/</link>
    <guid isPermaLink="false">letterboxd-watch-${id}</guid>
    <pubDate>Mon, 24 Aug 2026 02:16:53 +0000</pubDate>
    <letterboxd:watchedDate>2026-08-23</letterboxd:watchedDate>
    <letterboxd:filmTitle>${title}</letterboxd:filmTitle>
    <letterboxd:filmYear>2023</letterboxd:filmYear>
    <letterboxd:memberRating>4.0</letterboxd:memberRating>
  </item>`;
const diary = (...items: string[]) =>
  `<?xml version="1.0"?><rss version="2.0" xmlns:letterboxd="https://letterboxd.com">` +
  `<channel><title>Letterboxd</title>${items.join("")}</channel></rss>`;

const FILMS: Answers = {
  "https://letterboxd.com/": { body: diary(film("1", "Past Lives")) },
};
const X_POSTS: Answers = {
  [X_URL]: { body: fixture("anyapi.x.user_posts.json") },
};
const LINKEDIN_POSTS: Answers = {
  [LINKEDIN_URL]: { body: fixture("anyapi.linkedin.profile_posts.json") },
};
const EVERYTHING = { ...FILMS, ...X_POSTS, ...LINKEDIN_POSTS };

/** Runs before the script does: a stub fetch, a fixed clock, dead sockets. */
const PRELOAD = `
import { appendFileSync, readFileSync } from "node:fs";
import net from "node:net";

const { answers, now, log } = JSON.parse(process.env.REFRESH_TEST);
net.Socket.prototype.connect = () => {
  throw new Error("this test must not open a socket");
};
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [now]));
  }
  static now() {
    return RealDate.parse(now);
  }
};
globalThis.fetch = async (input, options = {}) => {
  const url = String(input);
  // What the snapshot on disk said at the moment of the call.
  let recorded = null;
  try {
    recorded = JSON.parse(
      readFileSync(new URL("./src/lib/media/live.json", import.meta.url), "utf8"),
    ).anyapiAttempts ?? null;
  } catch {}
  appendFileSync(
    log,
    JSON.stringify({ url, method: options.method ?? "GET", recorded }) + "\\n",
  );
  const key = Object.keys(answers).find((prefix) => url.startsWith(prefix));
  if (!key) return new Response("not found", { status: 404 });
  return new Response(answers[key].body ?? "", { status: answers[key].status ?? 200 });
};
`;

interface Call {
  url: string;
  method: string;
  recorded: Record<string, string> | null;
}
interface Item {
  id: string;
  source: string;
  title: string;
}
interface Snapshot {
  items: Item[];
  generatedAt: string | null;
  anyapiAttempts?: Record<string, string>;
}

const seeded = (source: string, n = 1): Item & Record<string, unknown> => ({
  id: `${source}:old-${n}`,
  source,
  kind: source === "letterboxd" ? "film" : "post",
  title: `Old ${source} ${n}`,
  url: `https://example.com/${source}/${n}`,
  publishedAt: "2026-08-01T00:00:00.000Z",
});
const OLD: Snapshot = {
  items: [seeded("letterboxd"), seeded("x"), seeded("x", 2), seeded("linkedin")],
  generatedAt: "2026-11-16T06:33:00.000Z",
  anyapiAttempts: {
    x: "2026-11-16T06:31:00.000Z",
    linkedin: "2026-11-16T06:31:00.000Z",
  },
};

describe("refresh-media, run for real with the network stubbed out", () => {
  let dir: string;
  let liveJson: string;

  beforeEach(async () => {
    // realpath: the script runs only when argv[1] is its own resolved path,
    // and macOS keeps its temp directory behind a symlink.
    dir = await realpath(await mkdtemp(join(tmpdir(), "refresh-cadence-")));
    liveJson = join(dir, "src", "lib", "media", "live.json");
    await mkdir(join(dir, "scripts"), { recursive: true });
    await mkdir(join(dir, "src", "lib", "media"), { recursive: true });
    await copyFile(
      join(ROOT, "scripts", "refresh-media.mjs"),
      join(dir, "scripts", "refresh-media.mjs"),
    );
    await cp(join(ROOT, "scripts", "lib"), join(dir, "scripts", "lib"), {
      recursive: true,
    });
    await symlink(join(ROOT, "node_modules"), join(dir, "node_modules"), "dir");
    await writeFile(join(dir, "preload.mjs"), PRELOAD);
  });
  afterEach(async () => {
    // Removes the link itself, never what it points at.
    await rm(dir, { recursive: true, force: true });
  });

  const seed = (snapshot: unknown) =>
    writeFile(liveJson, `${JSON.stringify(snapshot, null, 2)}\n`);
  const raw = () => readFile(liveJson, "utf8");
  const read = async () => JSON.parse(await raw()) as Snapshot;
  const from = (snapshot: Snapshot, source: string) =>
    snapshot.items.filter((item) => item.source === source);

  async function refresh(
    now: string,
    answers: Answers,
    {
      env = { ANYAPI_KEY: "dummy-key-for-tests" },
      args = [],
    }: { env?: Record<string, string>; args?: string[] } = {},
  ) {
    const log = join(dir, "calls.jsonl");
    await writeFile(log, "");
    // A bare environment: a real key in the developer's shell stays there.
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      [
        "--import",
        pathToFileURL(join(dir, "preload.mjs")).href,
        join(dir, "scripts", "refresh-media.mjs"),
        ...args,
      ],
      {
        cwd: dir,
        env: {
          PATH: process.env.PATH ?? "",
          ...env,
          REFRESH_TEST: JSON.stringify({ answers, now, log }),
        },
      },
    );
    const calls = (await readFile(log, "utf8"))
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Call);
    return {
      calls,
      paid: calls.filter((call) => call.url.startsWith("https://api.getanyapi.com/")),
      output: stdout + stderr,
    };
  }

  // Thursday 2026-11-19 is the first slot the old gate missed for good.
  const THURSDAY = "2026-11-19T10:22:00.000Z";
  const LATER = "2026-11-19T20:38:00.000Z";
  const MONDAY = "2026-11-23T07:40:00.000Z";
  const BOTH = { x: THURSDAY, linkedin: THURSDAY };

  it("fetches both lanes on the slot's first run and not again until the next slot", async () => {
    await seed(OLD);
    const run = await refresh(THURSDAY, EVERYTHING);
    expect(run.paid.map((call) => call.url)).toEqual([X_URL, LINKEDIN_URL]);
    const after = await read();
    expect(after.anyapiAttempts).toEqual(BOTH);
    expect(after.generatedAt).toBe(THURSDAY);
    expect(from(after, "x").length).toBeGreaterThan(0);
    expect(from(after, "linkedin").length).toBeGreaterThan(0);
    // The posts are replaced; the film, older than the feed, is kept.
    expect(
      after.items.filter((item) => item.id.includes("old-")).map((item) => item.id),
    ).toEqual(["letterboxd:old-1"]);

    // Same slot: nothing paid, and with no new film the file is not touched.
    const bytes = await raw();
    const second = await refresh(LATER, EVERYTHING);
    expect(second.paid).toEqual([]);
    expect(await raw()).toBe(bytes);

    // Same slot with a new film: the posts and the record both ride along.
    const third = await refresh("2026-11-20T03:17:00.000Z", {
      ...EVERYTHING,
      "https://letterboxd.com/": {
        body: diary(film("2", "Perfect Days"), film("1", "Past Lives")),
      },
    });
    expect(third.paid).toEqual([]);
    const withFilm = await read();
    expect(from(withFilm, "letterboxd").map((item) => item.id)).toEqual([
      "letterboxd:letterboxd-watch-2",
      "letterboxd:letterboxd-watch-1",
      "letterboxd:old-1",
    ]);
    expect(from(withFilm, "x")).toEqual(from(after, "x"));
    expect(withFilm.anyapiAttempts).toEqual(BOTH);

    const nextSlot = await refresh(MONDAY, EVERYTHING);
    expect(nextSlot.paid).toHaveLength(2);
    expect((await read()).anyapiAttempts).toEqual({ x: MONDAY, linkedin: MONDAY });
  });

  it("has the attempt on disk before the money is spent", async () => {
    await seed(OLD);
    const { paid } = await refresh(THURSDAY, EVERYTHING);
    expect(paid[0]?.recorded?.x).toBe(THURSDAY);
    expect(paid[1]?.recorded).toEqual(BOTH);
  });

  it("reports the pictures of the posts apart from the posts", async () => {
    await seed(OLD);
    const report = join(dir, "feeds.json");
    const env = { ANYAPI_KEY: "dummy-key-for-tests", MEDIA_REPORT: report };
    const pictures = async () =>
      (JSON.parse(await readFile(report, "utf8")) as { feed: string; ok: boolean }[])
        .filter(({ feed }) => feed.startsWith("x"))
        .map(({ feed, ok }) => [feed, ok]);

    // The captured answer predates the media AnyAPI lists now.
    const without = await refresh(THURSDAY, EVERYTHING, { env });
    expect(await pictures()).toEqual([["x pictures", false], ["x", true]]);
    expect(without.output).toContain("lists no media");

    const timeline = JSON.parse(fixture("anyapi.x.user_posts.json")) as {
      output: { data: { tweets: Record<string, unknown>[] } };
    };
    const src = "https://pbs.twimg.com/media/new.jpg";
    for (const tweet of timeline.output.data.tweets) tweet.media = [{ type: "photo", url: src }];
    const listed = { [X_URL]: { body: JSON.stringify(timeline) } };
    await refresh(MONDAY, { ...EVERYTHING, ...listed }, { env });
    expect(await pictures()).toEqual([["x pictures", true], ["x", true]]);
    const posts = from(await read(), "x");
    expect(posts.length).toBeGreaterThan(0);
    for (const post of posts) expect(post).toMatchObject({ image: { src } });
  });

  it.each<[string, Answer]>([
    ["an HTTP failure", { status: 502, body: "bad gateway" }],
    ["a body that is not JSON", { body: "<html>429</html>" }],
    ["an answer with nothing usable", { body: JSON.stringify({ output: { data: {} } }) }],
  ])("spends the slot on %s, keeping the old posts", async (_name, answer) => {
    await seed(OLD);
    const answers = { ...FILMS, [X_URL]: answer, [LINKEDIN_URL]: answer };
    expect((await refresh(THURSDAY, answers)).paid).toHaveLength(2);
    const after = await read();
    expect(after.anyapiAttempts).toEqual(BOTH);
    expect(from(after, "x")).toEqual(from(OLD, "x"));
    expect(from(after, "linkedin")).toEqual(from(OLD, "linkedin"));

    const bytes = await raw();
    expect((await refresh(LATER, answers)).paid).toEqual([]);
    expect(await raw()).toBe(bytes);
  });

  it("records the attempts, and nothing else, when every feed failed", async () => {
    await seed(OLD);
    expect((await refresh(THURSDAY, {})).paid).toHaveLength(2);
    expect(await raw()).toBe(
      `${JSON.stringify({ ...OLD, anyapiAttempts: BOTH }, null, 2)}\n`,
    );
    expect((await refresh(LATER, {})).paid).toEqual([]);
  });

  it("records the attempts, and nothing else, when the items came back the same", async () => {
    await seed(OLD);
    await refresh(THURSDAY, EVERYTHING);
    const before = await read();
    expect((await refresh(MONDAY, EVERYTHING)).paid).toHaveLength(2);
    // generatedAt still says Thursday: the items are that old.
    expect(await raw()).toBe(
      `${JSON.stringify(
        { ...before, anyapiAttempts: { x: MONDAY, linkedin: MONDAY } },
        null,
        2,
      )}\n`,
    );
  });

  it("tracks the lanes apart", async () => {
    await seed({
      ...OLD,
      anyapiAttempts: { x: "2026-11-19T06:31:00.000Z", linkedin: "garbage" },
    });
    const { paid } = await refresh(THURSDAY, EVERYTHING);
    expect(paid.map((call) => call.url)).toEqual([LINKEDIN_URL]);
    const after = await read();
    expect(after.anyapiAttempts).toEqual({
      x: "2026-11-19T06:31:00.000Z",
      linkedin: THURSDAY,
    });
    expect(from(after, "x")).toEqual(from(OLD, "x"));
  });

  it("tries both lanes once from a snapshot that has never recorded one", async () => {
    await seed({ items: OLD.items, generatedAt: OLD.generatedAt });
    expect((await refresh(THURSDAY, {})).paid).toHaveLength(2);
    expect((await refresh(LATER, {})).paid).toEqual([]);
    expect((await read()).items).toEqual(OLD.items);
  });

  it("still spends only once when there is no snapshot, or not a readable one", async () => {
    expect((await refresh(THURSDAY, {})).paid).toHaveLength(2);
    expect((await refresh(LATER, {})).paid).toEqual([]);
    await writeFile(liveJson, "{ truncated");
    expect((await refresh(THURSDAY, {})).paid).toHaveLength(2);
    expect((await refresh(LATER, {})).paid).toEqual([]);
  });

  it("makes no paid call when the attempt cannot be written down", async () => {
    await rm(join(dir, "src"), { recursive: true });
    const { paid, output } = await refresh(THURSDAY, EVERYTHING);
    expect(paid).toEqual([]);
    expect(output).toContain("x: failed (ENOENT");
  });

  it("ANYAPI_ALWAYS=1 fetches inside a spent slot and records that too", async () => {
    await seed({ ...OLD, anyapiAttempts: BOTH });
    const env = { ANYAPI_KEY: "dummy-key-for-tests", ANYAPI_ALWAYS: "1" };
    expect((await refresh(LATER, {}, { env })).paid).toHaveLength(2);
    expect((await read()).anyapiAttempts).toEqual({ x: LATER, linkedin: LATER });
  });

  it("keeps the record through a run with no key, which adds none of its own", async () => {
    await seed(OLD);
    expect((await refresh(THURSDAY, FILMS, { env: {} })).paid).toEqual([]);
    const after = await read();
    expect(from(after, "letterboxd")[0]?.title).toBe("Past Lives");
    expect(after.anyapiAttempts).toEqual(OLD.anyapiAttempts);

    await seed({ items: OLD.items, generatedAt: null });
    await refresh(THURSDAY, FILMS, { env: {} });
    expect(await read()).not.toHaveProperty("anyapiAttempts");
  });

  it("leaves the direct X API on every run, and unrecorded", async () => {
    await seed(OLD);
    const env = { X_BEARER_TOKEN: "dummy-token-for-tests", X_USER_ID: "1" };
    for (const now of [THURSDAY, LATER]) {
      const { calls, paid } = await refresh(now, FILMS, { env });
      expect(paid).toEqual([]);
      expect(calls.filter((call) => call.url.startsWith(DIRECT_X_URL))).toHaveLength(1);
    }
    expect((await read()).anyapiAttempts).toEqual(OLD.anyapiAttempts);
  });

  it("--right-size-only calls nothing and keeps the record", async () => {
    // An item whose picture is missing makes the pass rewrite the file.
    await seed({
      ...OLD,
      items: [
        { ...seeded("x"), image: { src: "/media/thumbs/0123456789ab.jpg", alt: "" } },
      ],
    });
    const { calls } = await refresh(THURSDAY, EVERYTHING, {
      args: ["--right-size-only"],
    });
    expect(calls).toEqual([]);
    expect(await read()).toEqual({ ...OLD, items: [seeded("x")] });
  });
});

describe("the site", () => {
  it("reads a snapshot that carries the record, items and all", async () => {
    vi.resetModules();
    vi.doMock("@/lib/media/live.json?raw", () => ({ default: JSON.stringify(OLD) }));
    const { loadMedia } = await import("@/lib/media/store");
    const ids = loadMedia().map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining(OLD.items.map((item) => item.id)));
    vi.doUnmock("@/lib/media/live.json?raw");
  });
});
