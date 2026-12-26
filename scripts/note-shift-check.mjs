/* Opens each note in a desktop window with the fonts held back, as a slow
   connection does, and measures how far the page moves when they arrive. The
   other browser checks wait for the fonts, so they cannot see this.

     npm run build && node scripts/note-shift-check.mjs

   It uses CHROME_PATH, as `npm run test:browser` does. */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromeExecutable, loadPlaywright } from "./bench/browser.mjs";
import { serve } from "./bench/serve.mjs";

const HELD = 1500;
/* Lines that break elsewhere come to 0.005. A sheet that changes its width
   comes to 0.03. */
const LIMIT = 0.015;

const { staticRoutes } = await import(pathToFileURL(resolve("dist-ssr/entry.js")).href);
const notes = staticRoutes().filter((route) => route.startsWith("/writing/"));
if (notes.length === 0) throw new Error("the build has no notes");

const { chromium } = await loadPlaywright();
const { url, close } = await serve("dist");
const browser = await chromium.launch({ executablePath: chromeExecutable() });

for (const note of notes) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let held = 0;
  await page.route("**/*.woff2", async (route) => {
    held += 1;
    await new Promise((done) => setTimeout(done, HELD));
    await route.continue();
  });
  await page.goto(url + note, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const moved = await page.evaluate(
    () =>
      new Promise((done) => {
        let total = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) total += /** @type {any} */ (entry).value;
        }).observe({ type: "layout-shift", buffered: true });
        setTimeout(() => done(total), 500);
      }),
  );
  const bad = held === 0 || moved > LIMIT;
  console.log(`${bad ? "✗" : "✓"} ${note} moves ${moved.toFixed(4)} of ${LIMIT} for ${held} fonts`);
  if (bad) process.exitCode = 1;
  await page.close();
}
await browser.close();
await close();
