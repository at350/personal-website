/* Opens the 3D book in a production build, in each browser engine: every page of
   it, a turn, and its two other modes, Ignite and Drift. The book prints each
   page into a picture before it draws it, and every engine makes that picture
   its own way, so a book that is right in Chrome can still have blank paper in
   Safari. Ignite and Drift add shaders that each browser compiles for itself.

     npm run build && BROWSER=firefox node scripts/book-check.mjs

   BROWSER is firefox, webkit (Safari's engine) or, left out, Chrome.
   `npx playwright-core install firefox webkit` gets the first two. On Linux
   without a screen, put `xvfb-run -a` in front: Firefox has no WebGL there
   otherwise.

   scripts/browser-check.mjs reads the same pages in the reader and phone views,
   in Chrome and Safari's engine, and holds them to the accessibility rules. It
   does not run in Firefox, so there this one opens those views as well. */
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

const BROWSER = process.env.BROWSER ?? "chromium";

const otherViews = [
  ...routes.map((route) => ({ name: "wide", device: WIDE, route })),
  ...routes.map((route) => ({ name: "narrow", device: NARROW, route })),
];
const jobs = [
  ...(BROWSER === "firefox" ? otherViews : []),
  ...routes.filter(isBook).map((route) => ({ name: "book", device: BOOK, route, visit: opensPrinted })),
  { name: "turn", device: BOOK, route: "/projects", visit: turnsThePage },
  { name: "ignite", device: BOOK, route: "/projects", visit: burnsThePage },
  { name: "drift", device: BOOK, route: "/projects", visit: driftsAndLands },
];

async function opens(page) {
  // Where the book cannot be drawn, the visit goes on in the reader.
  await page.locator(".bstage__canvas--drawn, main.reader").first().waitFor({ timeout: SLOW });
  if (await page.locator("main.reader").count()) throw new Error("the reader opened in place of the book");
  await page.locator(".bstage__arrow:not([disabled])").first().waitFor({ timeout: SLOW });
  // The book fades in, and a fast machine can look at it while it is still pale.
  await page.waitForFunction(
    () => {
      const canvas = document.querySelector(".bstage__canvas--drawn");
      return canvas !== null && getComputedStyle(canvas).opacity === "1";
    },
    undefined,
    { timeout: SLOW },
  );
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

async function choose(page, mode) {
  const button = page.locator(`.experience-dock button[aria-label^="${mode}" i]`);
  await button.evaluate((element) => /** @type {HTMLElement} */ (element).click());
}

/** The middle of the right-hand page, in the window. */
async function onThePage(page) {
  const box = await page.locator(".bstage__spread-pages").boundingBox();
  if (!box) throw new Error("the book has no open pages");
  return { x: box.x + box.width * 0.75, y: box.y + box.height * 0.5 };
}

async function look(page, name) {
  const picture = await page.screenshot();
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await sharp(picture).toFile(`${SHOTS}/${name}.png`);
  }
  return sharp(picture).greyscale().raw().toBuffer();
}

/** The share of the window that is clearly lighter or darker than it was. */
function changed(before, after) {
  return after.filter((grey, at) => Math.abs(grey - before[at]) > 40).length / after.length;
}

async function burnsThePage(page) {
  await opens(page);
  await choose(page, "ignite");
  await page.locator(".bstage--ignite-ready").waitFor({ timeout: SLOW });
  const whole = await look(page, "ignite-whole");
  const { x, y } = await onThePage(page);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForFunction(
    () => Number(document.querySelector(".ignite-hud__track")?.getAttribute("aria-valuenow")) >= 5,
    undefined,
    { timeout: SLOW },
  );
  await page.mouse.up();
  const share = changed(whole, await look(page, "ignite-burning"));
  return share < 0.02 ? ["the fire burns, but the page looks the same"] : [];
}

async function driftsAndLands(page) {
  await opens(page);
  await choose(page, "drift");
  await page.locator(".drift-hud.is-adrift").waitFor({ timeout: SLOW });
  // The book has lain down by now, so what changes from here on is the drift.
  const flat = await look(page, "drift-flat");
  const until = Date.now() + SLOW;
  let share = 0;
  while (share < 0.05 && Date.now() < until) share = changed(flat, await look(page, "drift-adrift"));
  await page.keyboard.press("Escape");
  await page.locator(".bstage:not(.bstage--drift)").waitFor({ timeout: SLOW });
  return [
    ...(share < 0.05 ? ["the pages are adrift, but they do not move"] : []),
    ...(await blankPages(page, "landed")),
  ];
}

/* The production build does not ask whether a shader compiled, because asking
   makes the page wait. So keep every program, and ask at the end. */
function keepPrograms() {
  const kept = [];
  /** @type {any} */ (window).keptPrograms = kept;
  for (const { prototype } of [WebGLRenderingContext, WebGL2RenderingContext]) {
    const linkProgram = prototype.linkProgram;
    prototype.linkProgram = function (program) {
      kept.push([this, program]);
      return linkProgram.call(this, program);
    };
  }
}

/** What the browser said of each shader program it would not take. */
function refusedPrograms(page) {
  return page.evaluate(() =>
    /** @type {any} */ (window).keptPrograms
      .filter(
        ([gl, program]) =>
          !gl.isContextLost() &&
          gl.isProgram(program) &&
          !gl.getProgramParameter(program, gl.LINK_STATUS),
      )
      .map(([gl, program]) => {
        const logs = (gl.getAttachedShaders(program) ?? []).map((one) => gl.getShaderInfoLog(one));
        const why = [gl.getProgramInfoLog(program), ...logs].filter(Boolean).join(" ");
        return `a shader was refused: ${why.replace(/\s+/g, " ").slice(0, 400)}`;
      }),
  );
}

async function check(browser, base, { device, route, visit }) {
  const context = await browser.newContext(device);
  await context.addInitScript(keepPrograms);
  const page = await context.newPage();
  const problems = [];
  const told = [];
  page.on("pageerror", (error) => problems.push(`script error: ${error.message}`));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  page.on("console", (message) => {
    if (message.type() === "error") told.push(message.text().split("\n")[0].slice(0, 300));
    if (/content.security.policy|trusted ?(html|script)/i.test(message.text())) problems.push(message.text());
  });
  try {
    await page.goto(base + route, { waitUntil: "load" });
    await page.locator("#root > :not(.prerender):not(.entry-press)").first().waitFor({ state: "attached" });
    await page.evaluate(() => document.fonts.ready);
    if (visit) {
      try {
        problems.push(...(await visit(page, route)));
      } finally {
        problems.push(...(await refusedPrograms(page)));
      }
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    if (overflow > 0) problems.push(`the page scrolls sideways by ${overflow}px`);
  } catch (error) {
    // Why the book gave up, or an error that React caught, is only in the console.
    problems.push(error.message.split("\n")[0], ...told.map((line) => `console: ${line}`));
  } finally {
    await context.close();
  }
  return problems;
}

/** What draws the 3D here, or why nothing does: without WebGL every visit to
    the book ends in the reader, and the machine is at fault, not the site. */
async function graphics(browser) {
  const page = await browser.newPage();
  const answer = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    let reason = "no reason given";
    canvas.addEventListener("webglcontextcreationerror", (event) => {
      reason = /** @type {WebGLContextEvent} */ (event).statusMessage || reason;
    });
    const gl = canvas.getContext("webgl2");
    return gl ? `WebGL by ${gl.getParameter(gl.RENDERER)}` : `no WebGL: ${reason}`;
  });
  await page.close();
  return answer;
}

const { chromium, firefox, webkit } = await loadPlaywright();
const launch = {
  // On some of GitHub's machines Firefox distrusts the graphics and turns WebGL 2
  // off. Told not to judge, it draws there as it does on the others.
  firefox: () => firefox.launch({ firefoxUserPrefs: { "webgl.force-enabled": true } }),
  webkit: () => webkit.launch(),
  chromium: () =>
    chromium.launch({
      executablePath: chromeExecutable(),
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    }),
}[BROWSER];
if (!launch) throw new Error(`BROWSER is firefox, webkit or chromium, not ${BROWSER}`);
const { url, close } = await serve("dist");
const browser = await launch();
console.log(`${BROWSER} ${browser.version()}, ${await graphics(browser)}`);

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
