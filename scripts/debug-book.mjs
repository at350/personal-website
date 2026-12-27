import sharp from "sharp";
import { loadPlaywright } from "./bench/browser.mjs";
import { serve } from "./bench/serve.mjs";
const { webkit } = await loadPlaywright();
const { url, close } = await serve("dist");
const browser = await webkit.launch();
let dumped = 0;
async function once(n, route, wait) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 640 } });
  const page = await context.newPage();
  page.on("console", (m) => console.log(`   [${n}] ${m.type()} ${m.text().slice(0, 200)}`));
  page.on("pageerror", (m) => console.log(`   [${n}] error ${m.message}`));
  await page.goto(url + route, { waitUntil: "load" });
  await page.locator(".bstage__canvas--drawn").first().waitFor();
  await page.locator(".bstage__arrow:not([disabled])").first().waitFor();
  await page.waitForTimeout(wait);
  const clips = await page.evaluate(() => [...document.querySelectorAll(".bstage__spread-pages > .page-face")].map((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x: x + width * 0.1, y: y + height * 0.1, width: width * 0.8, height: height * 0.8 };
  }));
  await page.addStyleTag({ content: ".bstage__spread { opacity: 0 !important; }" });
  const out = [];
  let blank = false;
  for (const pause of [0, 200, 1000, 3000]) {
    await page.waitForTimeout(pause);
    const row = [];
    for (const clip of clips) {
      const raw = await sharp(await page.screenshot({ clip })).greyscale().raw().toBuffer();
      const ink = raw.filter((v) => v < 128).length / raw.length;
      if (ink < 0.0001) blank = true;
      row.push(ink.toFixed(4));
    }
    out.push(row.join("/"));
  }
  console.log(`${n} ${route} wait=${wait} ${out.join("  ")}${blank ? "  BLANK" : ""}`);
  if (blank && dumped++ < 2) {
    const jpg = await sharp(await page.screenshot()).resize(700).jpeg({ quality: 55 }).toBuffer();
    console.log(`JPG ${n} ${jpg.toString("base64")}`);
  }
  await context.close();
}
let n = 0;
for (const wait of [0, 1500]) for (let i = 0; i < 4; i++)
  await Promise.all([once(n++, "/about", wait), once(n++, i % 2 ? "/resume" : "/contents", wait)]);
for (let i = 0; i < 4; i++) await once(n++, "/about", 0);
await browser.close();
await close();
