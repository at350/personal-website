/* Opens one issue for a feed that has stopped, and closes it when the feed is
   back. refresh-media.yml runs it after each refresh, which itself passes
   whatever the feeds do.

   A free feed is asked every few hours and misses now and then, so it has to
   miss three runs in a row. A paid one is asked twice a week: one miss counts.
   The runs before are read from the warnings they left. The issue is public
   and the error can hold a secret address, so it links to the log instead. */
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const MISSES = 3;
export const titleFor = (feed) => `The library gets nothing new from ${feed}`;
const warningFor = (feed) => `No answer from ${feed}`;

/**
 * What to do about each feed.
 * @param outcomes [{ feed, ok, paid }] from this run
 * @param open     titles of the open issues
 * @param before   for each earlier run, newest first, the warnings it left
 */
export function plan(outcomes, open, before) {
  const earlier = before.slice(0, MISSES - 1);
  return outcomes.flatMap(({ feed, ok, paid }) => {
    const isOpen = open.includes(titleFor(feed));
    if (ok) return isOpen ? [{ feed, do: "close" }] : [];
    const stopped =
      paid ||
      (earlier.length === MISSES - 1 &&
        earlier.every((warnings) => warnings.includes(warningFor(feed))));
    return stopped && !isOpen ? [{ feed, do: "open" }] : [];
  });
}

async function main() {
  const { GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_SERVER_URL, MEDIA_REPORT } = process.env;
  // The refresh always writes one. Without it nobody hears of a feed that has
  // stopped, so say so instead of passing.
  if (!MEDIA_REPORT || !existsSync(MEDIA_REPORT)) {
    console.log("::error title=The feeds were not checked::The refresh left no report where MEDIA_REPORT points.");
    process.exitCode = 1;
    return;
  }
  const outcomes = JSON.parse(readFileSync(MEDIA_REPORT, "utf8"));
  for (const { feed, ok } of outcomes) {
    if (!ok) console.log(`::warning title=${warningFor(feed)}::Its items stay as they were.`);
  }

  const api = async (path, method = "GET", body) => {
    const response = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}${path}`, {
      method,
      headers: { authorization: `Bearer ${GH_TOKEN}`, accept: "application/vnd.github+json" },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${method} ${path} answers ${response.status}`);
    return response.json();
  };

  const issues = await api("/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100");
  const before = [];
  if (outcomes.some(({ ok }) => !ok)) {
    const { workflow_runs: runs } = await api(
      "/actions/workflows/refresh-media.yml/runs?branch=main&status=completed&per_page=5",
    );
    for (const run of runs.filter(({ id }) => String(id) !== GITHUB_RUN_ID).slice(0, MISSES - 1)) {
      const { jobs } = await api(`/actions/runs/${run.id}/jobs`);
      const warnings = await Promise.all(jobs.map(({ id }) => api(`/check-runs/${id}/annotations`)));
      before.push(warnings.flat().map(({ title }) => title));
    }
  }

  const log = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`;
  for (const step of plan(outcomes, issues.map(({ title }) => title), before)) {
    const title = titleFor(step.feed);
    if (step.do === "open") {
      await api("/issues", "POST", {
        title,
        body: `The site still shows what ${step.feed} sent before. [The log of the last try](${log}) has the reason. This issue closes by itself when the feed answers again.`,
      });
    } else {
      const { number } = issues.find((issue) => issue.title === title);
      await api(`/issues/${number}/comments`, "POST", { body: `${step.feed} [answers again](${log}).` });
      await api(`/issues/${number}`, "PATCH", { state: "closed" });
    }
    console.log(`${step.do}: ${title}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
