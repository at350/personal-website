/* Opens a production build in Firefox: every page in a desktop window and a
   narrow one, and the 3D book. The book prints each page into a picture before
   it draws it, and every browser engine makes that picture its own way, so a
   book that is right in Chrome can still have blank paper here.

     npx playwright-core install firefox
     npm run build && node scripts/firefox-check.mjs

   On Linux without a screen, put `xvfb-run -a` in front: Firefox has no WebGL
   there otherwise.

   scripts/browser-check.mjs reads the same pages in Chrome and Safari's engine,
   and holds them to the accessibility rules. BROWSER=chromium runs this one in
   Chrome instead, to tell a fault of Firefox from a fault of the page. */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { chromeExecutable, loadPlaywright } from "./bench/browser.mjs";
import { serve } from "./bench/serve.mjs";

/* The book lies flat over some fifty frames, and without a graphics card a big
   window draws only two or three a second. */
const BOOK = { viewport: { width: 1000, height: 640 } };
const WIDE = { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" };
const NARROW = { viewport: { width: 390, height: 664 } };
const SLOW = 60_000;
/* The share of a page that is dark. Bare paper has none, and the page with the
   least on it, one line of a quotation, comes to 0.0004. */
const PRINTED = 0.0001;
/** A folder to keep the pictures of the book in, to look at afterwards. */
const SHOTS = process.env.SHOTS;

const { staticRoutes } = await import(pathToFileURL(resolve("dist-ssr/entry.js")).href);
const routes = staticRoutes();
const isBook = (route) => route !== "/reader" && !/^\/(writing|projects)\//.test(route);

const jobs = [
  ...routes.map((route) => ({ name: "wide", device: WIDE, route })),
  ...routes.map((route) => ({ name: "narrow", device: NARROW, route })),
  ...routes.filter(isBook).map((route) => ({ name: "book", device: BOOK, route, visit: opensPrinted })),
  { name: "turn", device: BOOK, route: "/projects", visit: turnsThePage },
];

async function opens(page) {
  // Where the book cannot be drawn, the visit goes on in the reader.
  await page.locator(".bstage__canvas--drawn, main.reader").first().waitFor({ timeout: SLOW });
  if (await page.locator("main.reader").count()) throw new Error("the reader opened in place of the book");
  await page.locator(".bstage__arrow:not([disabled])").first().waitFor({ timeout: SLOW });
}

/** Which of the open pages came out as bare paper. */
async function blankPages(page, name) {
  const pages = await page.evaluate(() =>
    [...document.querySelectorAll(".bstage__spread-pages > .page-face")].map((node) => {
      const { x, y, width, height } = node.getBoundingClientRect();
      // Clear of the edges, where the desk and the facing page show.
      return { x: x + width * 0.1, y: y + height * 0.1, width: width * 0.8, height: height * 0.8 };
    }),
  );
  if (pages.length === 0) return ["the book has no open pages"];
  // The live pages lie over the drawn ones, and would hide that those are bare.
  await page.addStyleTag({ content: ".bstage__spread { opacity: 0 !important; }" });
  const problems = [];
  for (const [at, clip] of pages.entries()) {
    const picture = await page.screenshot({ clip });
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await sharp(picture).toFile(`${SHOTS}/${name}-${at + 1}.png`);
    }
    const greys = await sharp(picture).greyscale().raw().toBuffer();
    const ink = greys.filter((grey) => grey < 128).length / greys.length;
    if (ink < PRINTED) problems.push(`open page ${at + 1} of ${pages.length} has nothing printed on it`);
  }
  return problems;
}

async function opensPrinted(page, route) {
  await opens(page);
  return blankPages(page, `open${route.replaceAll("/", "-")}`);
}

async function turnsThePage(page) {
  await opens(page);
  const folio = page.locator(".bstage__folio");
  const before = await folio.textContent();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(
    (was) => document.querySelector(".bstage__folio")?.textContent !== was,
    before,
    { timeout: SLOW },
  );
  return blankPages(page, "turned");
}

async function check(browser, base, { device, route, visit }) {
  const context = await browser.newContext(device);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(`script error: ${error.message}`));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  page.on("console", (message) => {
    if (/content.security.policy/i.test(message.text())) problems.push(message.text());
  });
  try {
    await page.goto(base + route, { waitUntil: "load" });
    await page.locator("#root > :not(.prerender):not(.entry-press)").first().waitFor({ state: "attached" });
    await page.evaluate(() => document.fonts.ready);
    if (visit) problems.push(...(await visit(page, route)));
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    if (overflow > 0) problems.push(`the page scrolls sideways by ${overflow}px`);
  } catch (error) {
    problems.push(error.message.split("\n")[0]);
  } finally {
    await context.close();
  }
  return problems;
}

const { chromium, firefox } = await loadPlaywright();
const { url, close } = await serve("dist");
const browser =
  process.env.BROWSER === "chromium"
    ? await chromium.launch({
        executablePath: chromeExecutable(),
        args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
      })
    : await firefox.launch();

let failed = 0;
const queue = [...jobs];
await Promise.all(
  Array.from({ length: 2 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const problems = await check(browser, url, job);
      failed += problems.length > 0 ? 1 : 0;
      console.log(`${problems.length ? "✗" : "✓"} ${job.name} ${job.route}`);
      for (const problem of new Set(problems)) console.log(`    ${problem}`);
    }
  }),
);
await browser.close();
await close();
console.log(failed ? `${failed} of ${jobs.length} checks failed` : `${jobs.length} checks passed`);
process.exitCode = failed ? 1 : 0;
