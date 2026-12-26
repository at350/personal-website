/* Takes a picture of every page in two builds and keeps the pages that differ,
   so a pull request can be judged by looking at it.

     node scripts/pr-shots.mjs <dist before> <dist after> <folder for pictures>

   The pages are read twice: on a phone, and as the linear reader on a desk,
   which sets the same pages the book does. The book itself is left out: its
   light and tilt are never the same twice. scripts/pr-shots-comment.mjs turns
   the folder into a comment. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { chromeExecutable, loadPlaywright } from "./bench/browser.mjs";
import { serve } from "./bench/serve.mjs";

const PHONE = { viewport: { width: 390, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" };
/* The cover tells the time, so both builds are read at the same one. */
const NOON = new Date("2026-01-05T12:00:00Z");
/* A colour a little off is how the same text comes out twice; this many
   pixels further off than that is a change. */
const TOLERANCE = 32;
const PIXELS = 60;

const [before, after, out] = process.argv.slice(2);
if (!out) throw new Error("usage: pr-shots.mjs <dist before> <dist after> <folder for pictures>");

const settle = (page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    for (const image of document.images) image.loading = "eager";
    await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
    // Whatever moves forever is held where it starts; the rest runs out.
    for (const animation of document.getAnimations()) {
      try {
        animation.finish();
      } catch {
        animation.pause();
        animation.currentTime = 0;
      }
    }
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });

async function open(browser, device, address) {
  const context = await browser.newContext({ ...device, timezoneId: "America/Chicago" });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOON);
  await page.goto(address, { waitUntil: "load" });
  await page.locator("#root > :not(.prerender):not(.entry-press)").first().waitFor({ state: "attached" });
  await settle(page);
  return page;
}

/** Every page of a build: its name, and its picture. */
async function read(browser, dist) {
  const { url, close } = await serve(dist);
  const shots = new Map();
  const phone = async () => {
    const page = await open(browser, PHONE, `${url}/`);
    const seen = new Map();
    for (;;) {
      const path = new URL(page.url()).pathname;
      const nth = (seen.get(path) ?? 0) + 1;
      seen.set(path, nth);
      await settle(page);
      shots.set(`Phone, ${path}${nth > 1 ? `, page ${nth}` : ""}`, await page.screenshot({ animations: "disabled" }));
      const next = page.getByRole("button", { name: "Next page" });
      if ((await next.getAttribute("aria-disabled")) === "true" || (await next.isDisabled())) break;
      await next.click();
      await page.locator("main.single:not([data-busy])").waitFor();
    }
    await page.context().close();
  };
  const desk = async () => {
    const page = await open(browser, DESK, `${url}/reader`);
    for (const section of await page.locator(".reader__spread").all()) {
      // Its id, not its title: a new title is a change to the same page.
      const name = (await section.getAttribute("id")).replace("spread-", "");
      await section.scrollIntoViewIfNeeded();
      await settle(page);
      shots.set(`Desktop, ${name}`, await section.screenshot({ animations: "disabled" }));
    }
    await page.context().close();
  };
  const articles = async () => {
    const sitemap = await readFile(join(dist, "sitemap.xml"), "utf8");
    const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, address]) => new URL(address).pathname);
    // One level down is a page of its own: a note, a project.
    for (const path of paths.filter((each) => each.split("/").length > 2)) {
      const page = await open(browser, DESK, url + path);
      shots.set(`Desktop, ${path}`, await page.screenshot({ fullPage: true, animations: "disabled" }));
      await page.context().close();
    }
  };
  await Promise.all([phone(), desk(), articles()]);
  await close();
  return shots;
}

async function differ(one, other) {
  const [a, b] = await Promise.all(
    [one, other].map((png) => sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })),
  );
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) return true;
  let count = 0;
  for (let i = 0; i < a.data.length; i += 3) {
    const off = Math.max(
      Math.abs(a.data[i] - b.data[i]),
      Math.abs(a.data[i + 1] - b.data[i + 1]),
      Math.abs(a.data[i + 2] - b.data[i + 2]),
    );
    if (off > TOLERANCE && (count += 1) > PIXELS) return true;
  }
  return false;
}

/** The desk before the phone, each in the order it was read. */
const asRead = (a, b) => a.startsWith("Phone") - b.startsWith("Phone");

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ executablePath: chromeExecutable() });
const [was, is] = await Promise.all([read(browser, before), read(browser, after)]);
await browser.close();

await mkdir(out, { recursive: true });
const changed = [];
for (const name of [...new Set([...is.keys(), ...was.keys()])].sort(asRead)) {
  const pair = { before: was.get(name), after: is.get(name) };
  if (pair.before && pair.after && !(await differ(pair.before, pair.after))) continue;
  const entry = { name };
  for (const [side, png] of Object.entries(pair)) {
    if (!png) continue;
    entry[side] = `${changed.length + 1}-${side}.webp`;
    await sharp(png)
      .resize({ width: 1000, height: 4000, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(join(out, entry[side]));
  }
  changed.push(entry);
}
await writeFile(join(out, "changed.json"), JSON.stringify({ pages: is.size, changed }, null, 2));
console.log(`${changed.length} of ${is.size} pages look different`);
for (const { name } of changed) console.log(`  ${name}`);
