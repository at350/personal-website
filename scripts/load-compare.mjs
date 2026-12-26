/* Opens two builds on a slow phone line and says whether the second is slower
   to open. scripts/size-limits.mjs weighs the files; this catches what weight
   does not show: a file asked for late, a script that holds up the first
   paint, work that keeps the app from starting.

     node scripts/load-compare.mjs <dist before> <dist after> [--rounds 3]

   The line and the processor are slowed by Chrome itself, so most of a load is
   waiting of a known length and a busy machine moves it little. The builds
   take turns, and which goes first alternates, so what noise is left falls on
   both. The 3D book is timed only until its stage is up: without a graphics
   card, drawing it says nothing about a visitor's. */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromeExecutable, loadPlaywright, parseArgs } from "./bench/browser.mjs";
import { serve } from "./bench/serve.mjs";

/* Slower than this by both measures is a regression. If a change is worth the
   wait, raise them in the same pull request. */
export const SLOWER_BY = { ratio: 1.05, ms: 100 };

/* Lighthouse's slow 4G line, and a mid-range phone's processor. */
const LINE = {
  offline: false,
  latency: 150,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
};
const CPU = 4;

const PHONE = { viewport: { width: 390, height: 664 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1000, height: 640 } };

/* `ready` is what the app draws first in that view. */
const LOADS = [
  { name: "Phone, cover", device: PHONE, path: "/", ready: "#root .single" },
  { name: "Phone, projects", device: PHONE, path: "/projects", ready: "#root .single" },
  { name: "Desktop, book", device: DESK, path: "/", ready: "#root .bstage" },
];
const MEASURES = [
  { key: "paint", what: "first paint" },
  { key: "largest", what: "largest paint" },
  { key: "ready", what: "app is up" },
];

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export const isSlower = (before, after) =>
  after > before * SLOWER_BY.ratio && after > before + SLOWER_BY.ms;

/** Runs in the page before anything else, and notes when things appear. */
function watch(ready) {
  const seen = { paint: 0, largest: 0, ready: 0 };
  Object.assign(window, { __seen: seen });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntriesByName("first-contentful-paint")) seen.paint = entry.startTime;
  }).observe({ type: "paint", buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) seen.largest = entry.startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
  const look = new MutationObserver(() => {
    if (!document.querySelector(ready)) return;
    seen.ready = performance.now();
    look.disconnect();
  });
  look.observe(document, { childList: true, subtree: true });
}

async function time(browser, url, { device, path, ready }) {
  const context = await browser.newContext(device);
  const page = await context.newPage();
  const chrome = await context.newCDPSession(page);
  await chrome.send("Network.enable");
  await chrome.send("Network.emulateNetworkConditions", LINE);
  await chrome.send("Emulation.setCPUThrottlingRate", { rate: CPU });
  await page.addInitScript(watch, ready);
  await page.goto(url + path, { waitUntil: "load" });
  await page.waitForFunction(() => /** @type {any} */ (window).__seen.ready > 0);
  const seen = await page.evaluate(() => /** @type {any} */ (window).__seen);
  await context.close();
  return seen;
}

async function main() {
  const args = parseArgs();
  const [before, after] = args._;
  if (!after) throw new Error("usage: load-compare.mjs <dist before> <dist after> [--rounds 3]");
  const rounds = Number(args.rounds || 3);

  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ executablePath: chromeExecutable() });
  const builds = await Promise.all([before, after].map((dist) => serve(resolve(dist))));
  try {
    for (const load of LOADS) {
      /** @type {{ paint: number, largest: number, ready: number }[][]} */
      const times = [[], []];
      for (let round = 0; round < rounds; round += 1) {
        for (const side of round % 2 ? [1, 0] : [0, 1]) {
          times[side].push(await time(browser, builds[side].url, load));
        }
      }
      for (const { key, what } of MEASURES) {
        const [was, is] = times.map((runs) => median(runs.map((run) => run[key])));
        // A page that never reports would otherwise pass as the fastest of all.
        if (!was || !is) throw new Error(`${load.name}: no time for "${what}"`);
        const slower = isSlower(was, is);
        console.log(`${slower ? "✗" : "✓"} ${load.name}, ${what}: ${Math.round(was)} ms before, ${Math.round(is)} ms after`);
        if (slower) process.exitCode = 1;
      }
    }
  } finally {
    await browser.close();
    await Promise.all(builds.map((build) => build.close()));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
