/* How close each captured page is to the live page it stands in for.

   The book shows a picture of a page while paper moves and the page itself at
   rest, so any difference between the two is seen as a jump. The picture is
   drawn by src/book3d/faceRaster.ts. This puts each of the 20 faces on screen
   in a dev server, photographs it, draws the same face with the rasterizer at
   the same scale, and counts the pixels that clearly differ: a colour channel
   off by more than 32 of 255. html-to-image, which the site falls back to, is
   counted beside it as the yardstick. Run it after changing the rasterizer, or
   after styling a page in a way no other page is styled.

     node scripts/bench/page-parity.mjs [--engine chromium|webkit|firefox]
       [--keys 2:verso,7:recto] [--dpr 2] [--max 60000]
       [--url http://localhost:5173] [--out bench-results/page-parity]

   It starts a dev server of its own unless --url names one. Some difference is
   normal, because browsers smooth type inside an image a little differently.
   So look at the sheets it writes, live beside captured beside the difference:
   what must never show is a missing picture, a line that moved, or another
   font. With --max it exits 1 when any page differs by more pixels than that,
   and it always does when the book itself fell back to html-to-image.
   WebKit and Firefox need `npx playwright-core install webkit firefox`. */
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { chromeExecutable, loadPlaywright, parseArgs } from "./browser.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = parseArgs();
const ENGINE = args.engine || "chromium";
const DPR = Number(args.dpr || 2);
const MAX = args.max === undefined ? Infinity : Number(args.max);
const OUT = resolve(ROOT, args.out || "bench-results/page-parity");
const PAGE = { width: 640, height: 853 };
/** A channel off by more than this is a difference somebody could see. */
const CLEAR = 32;

async function devServer() {
  const { createServer } = await import("vite");
  const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 5190 } });
  await server.listen();
  return server;
}

/** Opens the book and waits until every page has been captured. */
async function openBook(context, origin, onFallback = () => {}) {
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(`page error: ${error.message}`));
  page.on("request", (request) => {
    if (request.url().includes("/htmlToImageRaster")) onFallback();
  });
  await page.goto(`${origin}/`, { waitUntil: "load", timeout: 120000 });
  await page.waitForSelector('.bstage[aria-busy="false"] .bstage__canvas', {
    state: "attached",
    timeout: 120000,
  });
  await page.evaluate(async () => {
    const { getTextureProgress } = await import("/src/book3d/pageTextures.tsx");
    for (;;) {
      const { loaded, total } = getTextureProgress();
      if (loaded === total) return;
      await new Promise((done) => setTimeout(done, 100));
    }
  });
  return page;
}

/** Puts one face of the hidden farm on screen, or puts the farm away again. */
const show = (page, key) =>
  page.evaluate((shown) => {
    document.getElementById("page-parity")?.remove();
    if (!shown) return;
    const style = document.createElement("style");
    style.id = "page-parity";
    style.textContent = `
      [data-capture-farm] { height: 900px !important; opacity: 1 !important; z-index: 2147483647 !important; background: #fff }
      [data-capture-farm] [data-capture-key] { display: none !important }
      [data-capture-farm] [data-capture-key="${shown}"] { display: block !important }`;
    document.head.append(style);
  }, key);

/** The same face as the site draws it, and as html-to-image does. */
const capture = (page, key) =>
  page.evaluate(
    async ([shown, pixelRatio]) => {
      const { rasterizeFace } = await import("/src/book3d/faceRaster.ts");
      const { rasterizeWithHtmlToImage } = await import("/src/book3d/htmlToImageRaster.ts");
      const { CAPTURE_W: width, CAPTURE_H: height } = await import("/src/book3d/pageTextures.tsx");
      const face = document.querySelector(`[data-capture-key="${CSS.escape(shown)}"]`);
      const options = {
        width,
        height,
        pixelRatio,
        backgroundColor: "#ffffff",
        imagePlaceholder:
          "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=",
      };
      const own = (await rasterizeFace(face, options)).toDataURL("image/png");
      const library = (await rasterizeWithHtmlToImage(face, options)).toDataURL("image/png");
      return { own, library };
    },
    [key, DPR],
  );

const fromDataUrl = (url) => Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
const size = { width: PAGE.width * DPR, height: PAGE.height * DPR };

async function pixels(png) {
  return sharp(png)
    .removeAlpha()
    .extract({ left: 0, top: 0, ...size })
    .raw()
    .toBuffer();
}

/** Pixels that clearly differ, and a picture of every difference, four times over. */
function compare(live, drawn) {
  let clear = 0;
  const difference = Buffer.alloc(live.length);
  for (let i = 0; i < live.length; i += 3) {
    let worst = 0;
    for (let channel = i; channel < i + 3; channel += 1) {
      const delta = Math.abs(live[channel] - drawn[channel]);
      worst = Math.max(worst, delta);
      difference[channel] = 255 - Math.min(255, delta * 4);
    }
    if (worst > CLEAR) clear += 1;
  }
  return { clear, difference };
}

async function writeSheet(file, panels) {
  const raw = { ...size, channels: 3 };
  await sharp({
    create: { width: size.width * panels.length, height: size.height, channels: 3, background: "#fff" },
  })
    .composite(panels.map((input, i) => ({ input, raw, left: i * size.width, top: 0 })))
    .png()
    .toFile(file);
}

const server = args.url ? null : await devServer();
const origin = (args.url || server.resolvedUrls.local[0]).replace(/\/$/, "");
const playwright = await loadPlaywright();
const browser = await playwright[ENGINE].launch(
  ENGINE === "chromium"
    ? { executablePath: chromeExecutable(), headless: true }
    : { headless: true },
);
let failed = false;
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 970 },
    deviceScaleFactor: DPR,
  });
  // The first visit makes a fresh dev server bundle its dependencies, which
  // reloads the page; the second one is left alone.
  await (await openBook(context, origin)).close();
  let fellBack = false;
  const page = await openBook(context, origin, () => (fellBack = true));
  if (fellBack) {
    failed = true;
    console.log("The book drew at least one of these pages with html-to-image, not on its own.");
  }
  const keys = args.keys
    ? args.keys.split(",")
    : await page.evaluate(
        async () => (await import("/src/book3d/pageTextures.tsx")).ALL_PAGE_KEYS,
      );

  mkdirSync(OUT, { recursive: true });
  // Only the last run's sheets: the folder may be anybody's.
  for (const name of readdirSync(OUT)) {
    if (/^\d+-(recto|verso)\.png$/.test(name)) rmSync(join(OUT, name));
  }
  console.log(`${ENGINE} at ${DPR}x: pixels that clearly differ from the live page`);
  console.log("page          the site  html-to-image");
  const total = { own: 0, library: 0 };
  for (const key of keys) {
    await show(page, key);
    await page.waitForTimeout(120);
    const live = await pixels(await page.screenshot({ clip: { x: 0, y: 0, ...PAGE } }));
    await show(page, null);
    const drawn = await capture(page, key);
    const ownPixels = await pixels(fromDataUrl(drawn.own));
    const own = compare(live, ownPixels);
    const library = compare(live, await pixels(fromDataUrl(drawn.library)));
    await writeSheet(join(OUT, `${key.replace(":", "-")}.png`), [live, ownPixels, own.difference]);
    total.own += own.clear;
    total.library += library.clear;
    failed ||= own.clear > MAX;
    console.log(
      `${key.padEnd(10)} ${String(own.clear).padStart(11)}  ${String(library.clear).padStart(13)}` +
        (own.clear > MAX ? "  ← over --max" : ""),
    );
  }
  console.log(
    `${"all pages".padEnd(10)} ${String(total.own).padStart(11)}  ${String(total.library).padStart(13)}`,
  );
  console.log(`live | captured | difference, page by page: ${OUT}`);
} finally {
  await browser.close();
  await server?.close();
}
if (failed) process.exitCode = 1;
