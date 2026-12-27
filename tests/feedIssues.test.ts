import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

type Outcome = { feed: string; ok: boolean; paid: boolean };
let plan: (outcomes: Outcome[], open: string[], before: string[][]) => { feed: string; do: string }[];
let titleFor: (feed: string) => string;

beforeAll(async () => {
  ({ plan, titleFor } = await import(
    /* @vite-ignore */ pathToFileURL(resolve(process.cwd(), "scripts/feed-issues.mjs")).href
  ));
});

const missed: Outcome = { feed: "letterboxd", ok: false, paid: false };
const LEFT = ["No answer from letterboxd"];

describe("an issue for a feed that has stopped", () => {
  it("waits for a third miss in a row from a free feed", () => {
    expect(plan([missed], [], [])).toEqual([]);
    expect(plan([missed], [], [LEFT])).toEqual([]);
    expect(plan([missed], [], [LEFT, []])).toEqual([]);
    expect(plan([missed], [], [LEFT, ["No answer from goodreads"]])).toEqual([]);
    expect(plan([missed], [], [LEFT, LEFT])).toEqual([{ feed: "letterboxd", do: "open" }]);
  });

  it("does not wait with a paid feed, which is asked twice a week", () => {
    expect(plan([{ feed: "x", ok: false, paid: true }], [], [])).toEqual([{ feed: "x", do: "open" }]);
  });

  it("opens one, not one for each run", () => {
    expect(plan([missed], [titleFor("letterboxd")], [LEFT, LEFT])).toEqual([]);
  });

  it("closes it when the feed is back, and leaves the others", () => {
    const open = [titleFor("letterboxd"), titleFor("goodreads")];
    expect(plan([{ ...missed, ok: true }], open, [])).toEqual([{ feed: "letterboxd", do: "close" }]);
    expect(plan([{ ...missed, ok: true }], [], [])).toEqual([]);
  });
});

describe("the report of the refresh", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "feed-issues-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** Runs the script as CI does, with GitHub's answers made up. */
  function run(report: string) {
    const github = join(dir, "github.mjs");
    writeFileSync(
      github,
      `globalThis.fetch = async (url, { method, body }) => {
        if (method !== "GET") console.log("sent", method, new URL(url).pathname, body);
        return Response.json(url.includes("/actions/") ? { workflow_runs: [] } : []);
      };`,
    );
    return spawnSync(
      process.execPath,
      ["--import", pathToFileURL(github).href, resolve("scripts/feed-issues.mjs")],
      {
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          MEDIA_REPORT: report,
          GH_TOKEN: "none",
          GITHUB_REPOSITORY: "someone/site",
          GITHUB_RUN_ID: "1",
          GITHUB_SERVER_URL: "https://github.com",
        },
      },
    );
  }

  it("opens an issue from it", () => {
    const report = join(dir, "feeds.json");
    writeFileSync(report, JSON.stringify([{ feed: "x pictures", ok: false, paid: true }]));
    const { status, stdout } = run(report);
    expect(status).toBe(0);
    expect(stdout).toContain("sent POST /repos/someone/site/issues ");
    expect(stdout).toContain(titleFor("x pictures"));
  });

  it("does not pass without one", () => {
    const { status, stdout } = run(join(dir, "feeds.json"));
    expect(status).toBe(1);
    expect(stdout).toContain("::error title=The feeds were not checked::");
  });

  it("is read from where the publishing job receives it", () => {
    const workflow = readFileSync(resolve(".github/workflows/refresh-media.yml"), "utf8");
    const [refresh, publish] = workflow.split(/^ {2}publish:$/m) as [string, string];
    // The first job packs the report with the snapshot, under this name.
    expect(refresh).toContain('cp "$RUNNER_TEMP/feeds.json" "$out/feeds.json"');
    const received = publish.match(/download-artifact@[\s\S]*?path: (.+)/)?.[1];
    expect(publish.match(/MEDIA_REPORT: (.+)/)?.[1]).toBe(`${received}/feeds.json`);
  });
});
