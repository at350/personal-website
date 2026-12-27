/* eslint-disable no-undef */
import sharp from "sharp";
import { loadPlaywright } from "./bench/browser.mjs";
import { serve } from "./bench/serve.mjs";
const { webkit } = await loadPlaywright();
const { url, close } = await serve("dist");
const browser = await webkit.launch();
let dumped = 0;
const greys = async (png) => sharp(png).greyscale().raw().toBuffer();
async function once(n, route) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } });
  const page = await context.newPage();
  await page.goto(url + route, { waitUntil: "load" });
  await page.locator(".bstage__canvas--drawn").first().waitFor();
  await page.locator(".bstage__arrow:not([disabled])").first().waitFor();
  const clips = await page.evaluate(() => [...document.querySelectorAll(".bstage__spread-pages > .page-face")].map((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x: x + width * 0.1, y: y + height * 0.1, width: width * 0.8, height: height * 0.8 };
  }));
  await page.addStyleTag({ content: ".bstage__spread { opacity: 0 !important; }" });
  const out = [];
  const t = Date.now();
  let bad = null;
  for (let k = 0; k < 5; k++) {
    const png = await page.screenshot(k % 2 ? {} : { clip: clips[0] });
    const raw = await greys(png);
    const ink = raw.filter((v) => v < 128).length / raw.length;
    const mean = raw.reduce((a, b) => a + b, 0) / raw.length;
    out.push(`${Date.now() - t}ms ${ink.toFixed(4)} mean ${mean.toFixed(1)}`);
    if (k % 2 === 0 && ink < 0.0001) bad ??= png;
    if (k === 1 && bad && dumped < 3) bad = png;
  }
  const state = await page.evaluate(() => document.querySelector(".bstage").className);
  console.log(`${bad ? "BLANK" : "fine"} wait= ${n} ${route} ${out.join(" | ")} ${state}`);
  if (bad && dumped++ < 3) console.log(`JPG ${n} ${(await sharp(bad).resize(600).jpeg({ quality: 55 }).toBuffer()).toString("base64")}`);
  await context.close();
}
const routes = ["/about", "/profile", "/contact", "/contents", "/resume", "/writing"];
const queue = Array.from({ length: 60 }, (_, n) => n);
await Promise.all([0, 1].map(async () => { for (let n = queue.shift(); n !== undefined; n = queue.shift()) await once(n, routes[n % routes.length]); }));
await browser.close();
await close();
