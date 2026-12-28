/* Opens a production build in a real browser and reads every page the way a
   phone, the linear reader and the desktop book do. The unit tests run in
   jsdom, which lays nothing out, so a grid with the wrong number of tracks or
   grey type that is too faint passes them. This is where those are caught.

     npm run build && npm run test:browser

   It uses CHROME_PATH, or the Chrome for Testing the benchmarks use (README,
   Performance). Software WebGL is enough: nothing here is timed.

   BROWSER=webkit reads the pages in Safari's engine instead, which is what
   most phones have (`npx playwright-core install webkit` gets it). Printing, a
   finger and the 3D book can only be driven in Chrome, so those are left out. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { chromeExecutable, loadPlaywright } from "./bench/browser.mjs";
import { serve } from "./bench/serve.mjs";

const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
// Besides these, "region": everything on a page is inside a landmark.
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/* The site has one red, and on black paper it is 3.85:1 at small sizes. That
   is a design decision still to be made, so it is the one failure let by. */
const isRedOnBlack = (rule, node) =>
  rule === "color-contrast" &&
  node.any.some((check) => check.data?.fgColor === "#d7261e" && check.data?.bgColor === "#0e0e0c");

/* The library's columns are longer than the window they drift behind. axe does
   not see the window cut them off, so whichever cover has drifted level with
   the buttons above seems to lie on top of them. It names the next button too
   when the cover seems to reach both. */
const isBehindTheWall = (rule, node) => {
  const near = node.any
    .flatMap((check) => check.relatedNodes ?? [])
    .map(({ target }) => target.join(" "));
  const isCover = (target) => target.includes(".media-col__track");
  return (
    rule === "target-size" &&
    near.some(isCover) &&
    near.every((target) => isCover(target) || target.includes(".library__chip"))
  );
};
const isKnown = (rule, node) => isRedOnBlack(rule, node) || isBehindTheWall(rule, node);

const PHONE = {
  viewport: { width: 390, height: 664 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};
const SMALL_PHONE = { ...PHONE, viewport: { width: 320, height: 568 } };
const ON_ITS_SIDE = { ...PHONE, viewport: { width: 750, height: 342 } };
const TABLET = { viewport: { width: 768, height: 1024 } };
const DESKTOP = { viewport: { width: 1440, height: 900 } };
/* The book lies flat over some fifty frames, however long each takes to draw.
   Without a graphics card a big window draws two or three a second, and a busy
   machine then runs out of time. The book itself is the same in this one. */
const SMALL_DESKTOP = { viewport: { width: 1000, height: 640 } };
/* A desktop window at 200% zoom has half the room, in pixels twice the size. */
const ZOOMED = { viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 };
const READER = { ...DESKTOP, reducedMotion: "reduce" };

const { staticRoutes } = await import(pathToFileURL(resolve("dist-ssr/entry.js")).href);
const routes = staticRoutes();
const standalone = (route) => route === "/reader" || /^\/(writing|projects)\//.test(route);

const WEBKIT = process.env.BROWSER === "webkit";
const CHROME_ONLY = ["dark", "print", "touch", "book", "lost"];

const everyJob = [
  ...routes.map((route) => ({ name: "phone", device: PHONE, route })),
  ...routes.filter(standalone).map((route) => ({ name: "wide", device: READER, route })),
  { name: "wide", device: READER, route: "/no-such-page", missing: true },
  ...routes.map((route) => ({ name: "zoom", device: ZOOMED, route })),
  ...routes.map((route) => ({ name: "side", device: ON_ITS_SIDE, route })),
  { name: "side", device: ON_ITS_SIDE, route: "/about", visit: keysScrollThePage },
  { name: "side", device: ON_ITS_SIDE, route: "/projects", visit: contentsReachEveryPage },
  { name: "small", device: SMALL_PHONE, route: "/projects", visit: contentsReachEveryPage },
  { name: "small", device: SMALL_PHONE, route: "/projects", visit: pageFadesIntoItsPaper },
  { name: "small", device: SMALL_PHONE, route: "/resume", visit: pageFadesIntoItsPaper },
  { name: "paper", device: READER, route: "/reader", visit: paperKeepsItsShape },
  { name: "paper", device: { ...PHONE, reducedMotion: "reduce" }, route: "/reader", visit: paperKeepsItsShape },
  { name: "keys", device: ZOOMED, route: "/writing", visit: noteTakesTheFocus },
  { name: "next", device: PHONE, route: "/projects/peel", visit: nextStartsAtItsTop },
  { name: "next", device: DESKTOP, route: "/projects/peel", visit: nextStartsAtItsTop },
  { name: "lift", device: PHONE, route: "/projects/lucid", visit: pictureComesUpAndGoesBack },
  { name: "lift", device: ON_ITS_SIDE, route: "/projects/lucid", visit: pictureComesUpAndGoesBack },
  { name: "lift", device: DESKTOP, route: "/projects/turfiq", visit: pictureComesUpAndGoesBack },
  ...routes
    .filter((route) => route.startsWith("/projects/"))
    .map((route) => ({ name: "still", device: TABLET, route, visit: titleLandsInItsPlace })),
  // An address with a slash on the end opens the same page, not a 404.
  { name: "phone", device: PHONE, route: "/projects/" },
  { name: "wide", device: READER, route: `${routes.find((r) => r.startsWith("/writing/"))}/` },
  // So does one with a capital letter, a full stop or a file name's ending. The
  // first two are a 404 to the server, and the app puts them right.
  { name: "nearly", device: PHONE, route: "/Resume.", missing: true, visit: opensThePageMeant("/resume") },
  { name: "nearly", device: DESKTOP, route: "/projects.html", visit: opensThePageMeant("/projects") },
  { name: "nearly", device: DESKTOP, route: "/Projects/Peel", missing: true, visit: opensThePageMeant("/projects/peel") },
  { name: "dark", device: PHONE, route: "/", visit: paperStaysWhite },
  { name: "dark", device: DESKTOP, route: "/writing/why-a-magazine", visit: paperStaysWhite },
  { name: "guard", device: PHONE, route: "/projects", visit: stringsStayText },
  { name: "book", device: DESKTOP, route: "/", visit: turnThePage },
  { name: "keys", device: SMALL_DESKTOP, route: "/library", visit: keysReachThePage },
  { name: "lost", device: DESKTOP, route: "/projects", visit: readsOnWithoutGraphics },
  { name: "book", device: SMALL_DESKTOP, route: "/projects", visit: modesReturnTheirGraphics },
  ...["/projects", "/library", "/resume", "/contact"].map((route) => ({
    name: "book",
    device: SMALL_DESKTOP,
    route,
    visit: edgesLeaveThePageFree,
  })),
  { name: "phone", device: PHONE, route: "/library", visit: wallFillsThePage },
  { name: "phone", device: PHONE, route: "/library", visit: wallPauses },
  { name: "keys", device: PHONE, route: "/library", visit: wallShowsTheFocus },
  { name: "keys", device: DESKTOP, route: "/reader", visit: wallShowsTheFocus },
  { name: "book", device: SMALL_DESKTOP, route: "/library", visit: openWallShowsTheFocus },
  { name: "touch", device: PHONE, route: "/projects", visit: everySwipeCounts },
  { name: "touch", device: PHONE, route: "/writing", visit: tapAfterSwipeOpensTheNote },
  { name: "touch", device: PHONE, route: "/projects", visit: pinchMagnifies },
  { name: "return", device: PHONE, route: "/projects", visit: returnsToThePage },
  { name: "return", device: DESKTOP, route: "/reader", visit: returnsToThePlace },
  // The app's script is lost on the way, or is one the browser cannot read.
  ...[DESKTOP, PHONE].flatMap((device) => [
    { name: "no app", device, route: "/projects", appless: { how: "lost", spread: "features" } },
    { name: "no app", device, route: "/library", appless: { how: "unreadable", spread: "library" } },
  ]),
  // The app stops: on its first draw, and later, after an extension moved its page.
  ...[DESKTOP, PHONE].flatMap((device) => [
    { name: "crash", device, route: "/library", appless: { how: "crash", spread: "library" } },
    { name: "crash", device, route: "/writing/why-a-magazine", appless: { how: "moved", spread: "dispatches" } },
  ]),
  // Every page of the issue on a sheet of its own; the open spread elsewhere.
  { name: "print", device: READER, route: "/reader", visit: printsOneToASheet },
  { name: "print", device: PHONE, route: "/projects", visit: printsOneToASheet },
  { name: "print", device: DESKTOP, route: "/resume", visit: printsOneToASheet },
  // A note or a case study prints alone, without the grey round it.
  ...routes
    .filter((route) => standalone(route) && route !== "/reader")
    .map((route) => ({ name: "print", device: DESKTOP, route, visit: printsOnlyItsPaper })),
];
const jobs = everyJob.filter(
  ({ name, visit }) => !WEBKIT || !(CHROME_ONLY.includes(name) || visit === keysReachThePage),
);

function opensThePageMeant(address) {
  return async (page) => {
    const problems = [];
    const at = new URL(page.url()).pathname;
    if (at !== address) problems.push(`the address is ${at}, not ${address}`);
    if (await page.locator(".lost").count()) problems.push("the visitor is told there is no page");
    return problems;
  };
}

async function printsOneToASheet(page) {
  const reader = await page.locator(".reader > .reader__spread .reader__page").count();
  const problems = [];
  for (const format of ["Letter", "A4"]) {
    const pdf = (await page.pdf({ format })).toString("latin1");
    const sheets = pdf.match(/\/Type\s*\/Page\b(?!s)/g)?.length ?? 0;
    const wanted = reader || 2;
    if (sheets !== wanted) problems.push(`${format} takes ${sheets} sheets, not ${wanted}`);
  }
  return problems;
}

/* Room left under the paper goes on to a last sheet with nothing on it. */
async function printsOnlyItsPaper(page) {
  await page.emulateMedia({ media: "print" });
  const { room, shadow } = await page.evaluate(() => {
    const main = /** @type {Element} */ (document.querySelector("#root > :not(.prerender) article")?.parentElement);
    const paper = /** @type {Element} */ (main.querySelector("article"));
    return {
      room: Math.round(main.getBoundingClientRect().height - paper.getBoundingClientRect().height),
      shadow: getComputedStyle(paper).boxShadow,
    };
  });
  await page.emulateMedia({ media: null });
  const problems = [];
  if (room > 0) problems.push(`prints ${room}px of empty room round the paper`);
  if (shadow !== "none") problems.push("prints the shadow of the paper");
  return problems;
}

async function turnThePage(page) {
  const folio = page.locator(".bstage__folio");
  await page.locator(".bstage__arrow:not([disabled])").first().waitFor({ timeout: 45_000 });
  const before = await folio.textContent();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(
    (was) => document.querySelector(".bstage__folio")?.textContent !== was,
    before,
    { timeout: 45_000 },
  );
  return [];
}

/* A press on the book's edge pulls the page, so nothing on the page that takes
   a press of its own may lie under it, in a small window either. */
async function edgesLeaveThePageFree(page) {
  await page.locator(".bstage__edge--fore").waitFor({ state: "attached", timeout: 45_000 });
  const problems = [];
  for (const [width, height] of [[920, 700], [1000, 640], [1280, 720], [1440, 900], [1920, 600]]) {
    await page.setViewportSize({ width, height });
    // The book takes the new size on the frame after.
    await page.waitForFunction(
      (wanted) => {
        const paper = document.querySelector(".bstage__spread-pages")?.getBoundingClientRect();
        return paper !== undefined && Math.abs(paper.width / 2 - wanted) < 1;
      },
      Math.min(0.46 * width, 0.66 * height, (width - 160) / 2),
    );
    const { controls, covered, reach } = await page.evaluate(() => {
      const [paper, back, fore] = [
        ".bstage__spread-pages",
        ".bstage__edge--back",
        ".bstage__edge--fore",
      ].map((selector) => /** @type {Element} */ (document.querySelector(selector)).getBoundingClientRect());
      const boxes = [...document.querySelectorAll(".bstage__spread-pages :is(a[href], button)")]
        .map((node) => node.getBoundingClientRect())
        .filter((box) => box.width > 0);
      return {
        controls: boxes.length,
        covered: boxes.filter((box) => box.left < back.right || box.right > fore.left).length,
        reach: Math.min(back.right - paper.left, paper.right - fore.left),
      };
    });
    const size = `${width} by ${height}`;
    if (controls === 0) problems.push(`${size}: the open pages have nothing to press`);
    if (covered > 0) problems.push(`${size}: the book's edges cover ${covered} of ${controls} links and buttons`);
    if (reach < 20) problems.push(`${size}: only ${Math.round(reach)}px of the paper's edge can be pulled`);
  }
  return problems;
}

async function keysReachThePage(page) {
  await page.locator(".bstage__arrow:not([disabled])").first().waitFor({ timeout: 45_000 });
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement?.matches(".bstage__spread"), null, {
    timeout: 45_000,
  });
  await page.keyboard.press("Tab");
  const inside = await page.evaluate(() =>
    Boolean(document.activeElement?.closest(".bstage__spread-pages")),
  );
  return inside ? [] : ["Tab does not reach the links on the page"];
}

async function keysScrollThePage(page) {
  const paper = page.locator('.single__sheet[data-role="under"] .single__sheet-front > [tabindex="0"]');
  await paper.waitFor();
  for (let presses = 0; presses < 20; presses += 1) {
    await page.keyboard.press("Tab");
    if (await paper.evaluate((node) => node === document.activeElement)) {
      // On a machine this busy Chrome drops a scroll key now and then, on any
      // page at all, so one press that does nothing proves nothing.
      for (let tries = 0; tries < 5; tries += 1) {
        await page.keyboard.press("ArrowDown");
        const moved = await page
          .waitForFunction(() => (document.activeElement?.scrollTop ?? 0) > 0, null, { timeout: 3_000 })
          .then(() => true, () => false);
        if (moved) return [];
      }
      return ["the down arrow does not scroll the page"];
    }
  }
  return ["Tab does not reach a page that scrolls"];
}

/* The contents are longer than a phone on its side. Centred there, they once
   lost their first and last rows, with no way to scroll to them. */
async function contentsReachEveryPage(page) {
  await page.locator("#root .single__toc-open").click();
  const lost = await page.locator(".single__toc button").evaluateAll((rows) =>
    rows
      .filter((row) => {
        row.scrollIntoView({ block: "center", behavior: "instant" });
        const { left, top, width, height } = row.getBoundingClientRect();
        // Its edges too: a row half out of sight is not one a thumb can trust.
        return [1, height / 2, height - 1].some(
          (y) => !row.contains(document.elementFromPoint(left + width / 2, top + y)),
        );
      })
      .map((row) => row.textContent),
  );
  return lost.map((row) => `the contents cannot be scrolled to "${row}"`);
}

/* A page too long for the phone fades out behind its number, and the fade has
   to be the colour of that page: white on the black one hides the number. */
async function pageFadesIntoItsPaper(page) {
  const face = page.locator('#root > :not(.prerender) .single__sheet[data-role="under"] .single__sheet-front');
  await face.and(page.locator('[data-overflow-bottom="true"]')).waitFor();
  const { paper, fades } = await face.evaluate((front) => ({
    paper: getComputedStyle(/** @type {Element} */ (front.firstElementChild)).backgroundColor,
    fades: [...front.querySelectorAll(".single__fade")].map((fade) => getComputedStyle(fade).backgroundImage),
  }));
  return fades
    .filter((fade) => !fade.includes(`${paper} `))
    .map((fade) => `the page is ${paper} but fades into ${fade}`);
}

/* The pages of the stacked reader are as wide as the window lets them be, and
   nothing on them may move because the window is taller or shorter. Checked
   with motion off, or the entrances would move things too. */
async function paperKeepsItsShape(page) {
  const size = /** @type {{ width: number, height: number }} */ (page.viewportSize());
  const measure = async (height) => {
    await page.setViewportSize({ ...size, height });
    // The covers in the library drift, and are only drawn when they are near.
    return page.locator("#root > :not(.prerender) .reader__page").evaluateAll((papers) =>
      papers.map((paper) => {
        const { top } = paper.getBoundingClientRect();
        return [paper, ...paper.querySelectorAll("*")]
          .filter((node) => !node.closest(".media-col__track"))
          .map((node) => {
            const box = node.getBoundingClientRect();
            return { name: node.getAttribute("class"), at: [box.top - top, box.height].map(Math.round) };
          });
      }),
    );
  };
  const short = await measure(500);
  const tall = await measure(1600);
  if (short.length === 0) return ["the reader has no pages"];
  return short.flatMap((paper, index) => {
    const moved = paper.findIndex(({ at }, node) =>
      at.some((value, side) => Math.abs(value - (tall[index]?.[node]?.at[side] ?? Infinity)) > 1),
    );
    return moved < 0
      ? []
      : [`page ${index + 1} changes with the window's height: ${paper[moved]?.name ?? "a part of it"}`];
  });
}

async function noteTakesTheFocus(page) {
  const link = page.locator('#root > :not(.prerender) a[href^="/writing/"]').first();
  await link.focus();
  await page.keyboard.press("Enter");
  await page.locator(".reading__title").waitFor();
  const on = await page.evaluate(() => document.activeElement?.className);
  return on === "reading__title" ? [] : ["the focus is not on the title of the note"];
}

/** The link to the next case study is at the foot of this one. */
async function nextStartsAtItsTop(page) {
  const problems = [];
  const first = await page.locator(".case__title").textContent();
  // Twice, as some people click every link. It is still one page turned.
  await page.locator(".case__next").dblclick();
  await page.waitForFunction(
    (was) => document.querySelector(".case__title")?.textContent !== was,
    first,
  );
  const { depth, on } = await page.evaluate(() => ({
    depth: Math.round(window.scrollY),
    on: document.activeElement?.className,
  }));
  await page
    .waitForFunction(() => !document.querySelector(".leaf"), null, { timeout: 15_000 })
    .catch(() => problems.push("the page never finishes its turn"));
  if (depth !== 0) problems.push(`the next case study opens ${depth}px down`);
  if (on !== "case__title") problems.push("the focus is not on the title of the case study");
  return problems;
}

/* Every picture of a case study can be held up larger than the page shows it,
   and lands where it was. */
async function pictureComesUpAndGoesBack(page) {
  const problems = [];
  const pictures = page.locator("#root > :not(.prerender) .liftable");
  const count = await pictures.count();
  // A phone on its side: the picture runs past the window, and scrolls.
  const short = (page.viewportSize()?.height ?? 0) < 500;
  if (count === 0) problems.push("no picture can be lifted");
  for (let at = 0; at < count; at += 1) {
    const picture = pictures.nth(at);
    await picture.scrollIntoViewIfNeeded();
    const { width: small } = /** @type {{ width: number }} */ (await picture.boundingBox());
    const depth = await page.evaluate(() => window.scrollY);
    await picture.click();
    const { width, top, foot } = await page.locator(".lift__print").evaluate(async (node) => {
      const moves = document.getAnimations().filter(({ effect }) =>
        effect instanceof KeyframeEffect && effect.target?.closest(".lift"));
      await Promise.all(moves.map(({ finished }) => finished));
      const box = node.getBoundingClientRect();
      return { width: box.width, top: box.top, foot: window.innerHeight - box.bottom };
    });
    // The first picture is cut to a wide one, and is held up whole instead.
    if (at > 0 && width < small * 1.2) problems.push(`picture ${at + 1} is ${Math.round(width / small * 100)}% of its size on the page`);
    if (!short && (top < 0 || foot < 0)) problems.push(`picture ${at + 1} runs off the window`);
    await page.keyboard.press("Escape");
    await page.locator(".lift").waitFor({ state: "detached" });
    const after = await picture.evaluate((node) => ({
      depth: window.scrollY,
      focused: document.activeElement === node,
    }));
    if (after.depth !== depth) problems.push(`the page moved under picture ${at + 1}`);
    if (!after.focused) problems.push(`the focus does not return to picture ${at + 1}`);
  }
  return problems;
}

/* The title's own font comes after the page is first drawn. What stands in for
   it must take the same room, or the picture below jumps when it lands. */
async function titleLandsInItsPlace(page) {
  const pictureTop = async () => {
    await page.reload({ waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const picture = page.locator("#root > :not(.prerender) .case__opening");
    return picture.evaluate((node) => Math.round(node.getBoundingClientRect().top + window.scrollY));
  };
  const landed = await pictureTop();
  await page.route("**/Tanker-*", (route) => route.abort());
  const waiting = await pictureTop();
  await page.unroute("**/Tanker-*");
  const jump = Math.abs(landed - waiting);
  return jump > 4 ? [`the picture jumps ${jump}px when the title's font lands`] : [];
}

async function readsOnWithoutGraphics(page) {
  await page.locator(".bstage__canvas--drawn").waitFor({ timeout: 45_000 });
  await page.evaluate(() => {
    const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector(".bstage__canvas canvas"));
    canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
  });
  await page.locator("main.reader").waitFor({ timeout: 15_000 });
  return [];
}

/* The browser keeps sixteen WebGL contexts and takes the oldest, the book's,
   when it needs another. So Ignite and Drift must not leave theirs behind. */
async function modesReturnTheirGraphics(page) {
  await page.locator(".bstage__canvas--drawn").waitFor({ timeout: 45_000 });
  await page.evaluate(() => {
    const made = [];
    const getContext = HTMLCanvasElement.prototype.getContext;
    /** @type {any} */ (HTMLCanvasElement.prototype).getContext = function (kind, ...rest) {
      const context = getContext.call(this, kind, ...rest);
      if (context && kind.startsWith("webgl")) made.push(context);
      return context;
    };
    /** @type {any} */ (window).madeContexts = made;
  });
  for (const mode of ["ignite", "drift", "ignite", "drift"]) {
    const button = page.locator(`.experience-dock button[aria-label^="${mode}" i]`);
    await button.evaluate((element) => /** @type {HTMLElement} */ (element).click());
    await page.locator(`.${mode}-cursor`).waitFor({ state: "attached", timeout: 45_000 });
  }
  const kept = await page.evaluate(async () => {
    const contexts = /** @type {any} */ (window).madeContexts;
    const left = () => contexts.filter((one) => !one.canvas.isConnected);
    const held = () => left().filter((one) => !one.isContextLost()).length;
    const until = performance.now() + 5000;
    while (held() > 0 && performance.now() < until) await new Promise((next) => setTimeout(next, 50));
    return left().length ? held() : -1;
  });
  if (kept < 0) return ["Ignite and Drift drew nothing, so nothing was checked"];
  return kept > 0 ? [`${kept} canvases kept their graphics after they left the page`] : [];
}

async function wallFillsThePage(page) {
  await page.locator(".media-col").first().waitFor();
  const gaps = await page.evaluate(() =>
    [...document.querySelectorAll(".media-wall")].map(
      (wall) =>
        wall.getBoundingClientRect().right -
        (wall.lastElementChild?.getBoundingClientRect().right ?? 0),
    ),
  );
  return gaps
    .filter((gap) => Math.abs(gap) > 1)
    .map((gap) => `the library wall stops ${Math.round(gap)}px short of the page edge`);
}

/* The wall never stops by itself, so its button has to stop it (WCAG 2.2.2). */
/* The book's pages take the focus only once they lie open. */
async function openWallShowsTheFocus(page) {
  const shut = await keysReachThePage(page);
  return shut.length ? shut : wallShowsTheFocus(page);
}

/* The wall moves and its columns are longer than their windows, so a cover the
   keyboard goes to has to be brought into view, and stay there. */
async function wallShowsTheFocus(page) {
  const wall = page
    .locator("#root > :not(.prerender) .media-wall:not([data-capture-key] *)")
    .first();
  await wall.waitFor();
  // The keyboard, not a press, is what a page takes a focus from a script for.
  await page.keyboard.press("Shift");
  const { plates, hidden, drifting } = await wall.evaluate(async (node) => {
    const frames = () =>
      new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const all = /** @type {HTMLElement[]} */ ([...node.querySelectorAll('[data-copy="0"] a')]);
    const hidden = [];
    let drifting = 0;
    for (const plate of all) {
      plate.focus();
      await frames();
      const box = plate.getBoundingClientRect();
      const column = /** @type {Element} */ (plate.closest(".media-col"));
      const view = column.getBoundingClientRect();
      const top = Math.max(box.top, view.top, 0);
      const seen = Math.min(box.bottom, view.bottom, window.innerHeight) - top;
      if (seen < 0.9 * Math.min(box.height, view.height)) hidden.push(plate.textContent?.slice(0, 30));
      await frames();
      if (Math.abs(plate.getBoundingClientRect().top - box.top) > 0.5) drifting += 1;
    }
    return { plates: all.length, hidden, drifting };
  });
  const problems = [];
  if (plates === 0) problems.push("the library wall has no covers to go to");
  if (hidden.length) problems.push(`${hidden.length} of ${plates} covers have the focus out of view: ${hidden[0]}`);
  if (drifting) problems.push(`${drifting} covers drift away with the focus on them`);
  return problems;
}

async function wallPauses(page) {
  // One wall only: the phone prints the next page a moment after this one, and
  // its columns joining the list would read as movement.
  const wall = page.locator("#root > :not(.prerender) .media-wall").first();
  const offsets = () =>
    wall.evaluate((node) =>
      [...node.querySelectorAll(".media-col__track")]
        .map((track) => getComputedStyle(track).transform)
        .join(),
    );
  // A busy page can go a while without a frame, so starting is waited for.
  const starts = async () => {
    const before = await offsets();
    for (let tries = 0; tries < 40; tries += 1) {
      await page.waitForTimeout(250);
      if ((await offsets()) !== before) return true;
    }
    return false;
  };
  const problems = [];
  await wall.waitFor();
  if (!(await starts())) problems.push("the library wall does not move");
  await page.getByRole("button", { name: "Pause the moving wall" }).first().click();
  // A pause takes hold on the next frame.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const stopped = await offsets();
  await page.waitForTimeout(1000);
  if ((await offsets()) !== stopped) problems.push("the library wall moves after Pause");
  await page.getByRole("button", { name: "Play the moving wall" }).first().click();
  if (!(await starts())) problems.push("the library wall stays still after Play");
  return problems;
}

/** A finger drawn across the paper, as the browser reports a real one. */
async function finger(page) {
  const session = await page.context().newCDPSession(page);
  const touch = (type, x) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined ? [] : [{ x, y: 400 }],
    });
  return async (from, to) => {
    await touch("touchStart", from);
    for (let step = 1; step <= 8; step += 1) {
      await touch("touchMove", from + ((to - from) * step) / 8);
      await page.waitForTimeout(12);
    }
    await touch("touchEnd");
  };
}

/** What is wrong when the phone does not come to rest on page `number`. */
async function restsOn(page, number, after) {
  const folio = page.locator("#root .single__folio");
  await page
    .waitForFunction(
      (wanted) =>
        document.querySelector("#root .single:not([data-busy]) .single__folio")?.textContent === wanted,
      number,
      { timeout: 15000 },
    )
    .catch(() => {});
  const shown = await folio.textContent();
  if (shown === number) return [];
  const turning = await page.locator("#root .single[data-busy]").count();
  return [`page ${shown} is ${turning ? "still turning" : "open"} after ${after}, not ${number}`];
}

/** Swipes made while a page is still turning are pages too. */
async function everySwipeCounts(page) {
  const swipe = await finger(page);
  for (let i = 0; i < 3; i += 1) await swipe(330, 60);
  return restsOn(page, "11", "three quick swipes from 08");
}

async function tapAfterSwipeOpensTheNote(page) {
  const swipe = await finger(page);
  await swipe(330, 60);
  const problems = await restsOn(page, "17", "a swipe from 16");
  await swipe(60, 330);
  problems.push(...(await restsOn(page, "16", "a swipe back from 17")));
  await page.locator('#root [data-role="under"] a[href*="/writing/"]').first().tap();
  const opened = await page.waitForURL("**/writing/*", { timeout: 3000 }).then(() => true, () => false);
  if (!opened) problems.push("the first tap after a swipe does not open the note");
  return problems;
}

/** Two fingers magnify a page, and one then moves about it: it turns nothing. */
async function pinchMagnifies(page) {
  const session = await page.context().newCDPSession(page);
  const touch = (type, ...across) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: across.map((x, id) => ({ x, y: 400, id })),
    });
  // A busy browser joins several moves into one, and the start of a pinch only
  // tells it apart from a scroll: joined into two moves, a pinch does nothing.
  // So the fingers go in small steps, and may try again.
  const magnified = async () => {
    for (let tries = 0; tries < 3; tries += 1) {
      await touch("touchStart", 170, 220);
      for (let step = 1; step <= 16; step += 1) {
        await touch("touchMove", 170 - step * 6, 220 + step * 6);
        await page.waitForTimeout(30);
      }
      await touch("touchEnd");
      await page.waitForTimeout(500);
      if (await page.evaluate(() => (window.visualViewport?.scale ?? 1) > 1.2)) return true;
    }
    return false;
  };
  if (!(await magnified())) return ["a pinch does not magnify the page"];
  const swipe = await finger(page);
  // The second swipe each way starts at the edge, with no more page to show.
  for (const [from, to] of [[280, 130], [280, 130], [130, 280], [130, 280]]) {
    await swipe(from, to);
    await page.waitForTimeout(300);
  }
  return restsOn(page, "08", "swipes across a magnified page");
}

/** The second page of a spread has no address, but it is still the page left. */
async function returnsToThePage(page) {
  // The printed page has the same button until the app takes its place.
  await page.locator("#root > :not(.prerender)").getByRole("button", { name: "Next page" }).click();
  const problems = await restsOn(page, "09", "Next page from 08");
  // The page is in view up to a tenth of a second before the browser's history
  // names it, and no reader reloads in between. If it never does, 08 opens.
  await page
    .waitForFunction(() => window.history.state?.usr?.face !== undefined, null, { timeout: 5000 })
    .catch(() => {});
  await page.reload();
  problems.push(...(await restsOn(page, "09", "a reload on 09")));
  await page.goto("about:blank");
  await page.goBack();
  problems.push(...(await restsOn(page, "09", "leaving 09 and coming back")));
  return problems;
}

async function returnsToThePlace(page) {
  const problems = [];
  const isBack = (after, depth = 3000) =>
    page
      .waitForFunction((wanted) => Math.abs(window.scrollY - wanted) < 2, depth, { timeout: 15000 })
      .catch(async () => {
        const at = await page.evaluate(() => Math.round(window.scrollY));
        problems.push(`the reader is at ${at}px after ${after}, not ${depth}px`);
      });
  await page.evaluate(() => window.scrollTo(0, 3000));
  await page.waitForTimeout(500);
  await page.reload();
  await isBack("a reload");
  await page.goto("about:blank");
  await page.goBack();
  await isBack("leaving and coming back");
  // Gone before the page has come to rest.
  await page.evaluate(() => window.scrollTo(0, 5000));
  await page.reload();
  await isBack("a reload straight after a scroll", 5000);
  return problems;
}

/** Loads a page whose app never starts, or stops. The printed issue has to stand in. */
async function openWithoutApp(page, address, { how, spread }) {
  if (how === "lost" || how === "unreadable") {
    await page.route(/\/assets\/index-[^/]*\.js$/, (request) =>
      how === "lost"
        ? request.abort()
        : request.fulfill({ contentType: "text/javascript", body: "let = = 1;" }),
    );
  }
  if (how === "crash") {
    // The app names the page once it has drawn it. That fails, once.
    await page.addInitScript(() =>
      Object.defineProperty(document, "title", {
        get: () => "",
        set: () => {
          Reflect.deleteProperty(document, "title");
          throw new Error("made to fail");
        },
        configurable: true,
      }),
    );
  }
  await page.goto(address, { waitUntil: "load" });
  if (how === "moved") {
    await page.locator("#root > :not(.prerender) a[href='/writing']").first().waitFor();
    await page.evaluate(() => {
      const root = /** @type {HTMLElement} */ (document.getElementById("root"));
      const box = document.createElement("div");
      box.append(/** @type {Element} */ (root.firstElementChild));
      root.prepend(box);
      /** @type {HTMLElement} */ (box.querySelector("a[href='/writing']")).click();
    });
  }
  await page.locator(".prerender .reader__spread").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const left = await page.locator(".entry-press, #first-page").filter({ visible: true }).count();
  const problems = left ? ["the loader or the phone's first page is still up"] : [];
  // A spread stops a little short of the top, clear of the masthead.
  const off = await page
    .locator(`.prerender #spread-${spread}`)
    .evaluate((node) => Math.round(node.getBoundingClientRect().top));
  if (Math.abs(off) > 120) problems.push(`the page that was asked for is ${off}px away`);
  return problems;
}

/** The page's policy keeps a string from becoming HTML, whoever writes it, and
    nobody can make a rule of their own to let one in. This page has used up the
    name for its printed first page, and the browser gives a name out once. */
async function stringsStayText(page) {
  return page.evaluate(() => {
    if (!("trustedTypes" in window)) return [];
    const allowed = (write) => {
      try {
        write();
        return true;
      } catch {
        return false;
      }
    };
    const element = document.createElement("div");
    const found = [];
    if (allowed(() => { element.innerHTML = "<b>hi</b>"; })) found.push("the page takes a string as HTML");
    for (const name of ["default", "first-page"]) {
      const rules = { createHTML: (/** @type {string} */ html) => html };
      if (allowed(() => /** @type {any} */ (window).trustedTypes.createPolicy(name, rules))) {
        found.push(`the page takes a new rule named "${name}"`);
      }
    }
    return found;
  });
}

/** Chrome on a phone can darken every site it opens. This one stays white. */
async function paperStaysWhite(page) {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setAutoDarkModeOverride", { enabled: true });
  // Two frames, for the page to be drawn again under the new setting.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const { channels } = await sharp(await page.screenshot()).removeAlpha().stats();
  const light = Math.round(channels.reduce((sum, { mean }) => sum + mean, 0) / channels.length);
  // White paper with its type and pictures is near 230 of 255; darkened, 35 to 106.
  return light > 180 ? [] : [`a browser that darkens sites turns the paper dark (${light} of 255)`];
}

async function check(browser, base, { device, route, missing, visit, appless }) {
  const context = await browser.newContext(device);
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => {
    if (!appless || appless.how === "lost") problems.push(`script error: ${error.message}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && !(missing && response.url() === base + route)) {
      problems.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on("console", (message) => {
    // Its attempts are meant to be stopped, and the browser reports each one.
    if (visit === stringsStayText) return;
    if (/content security policy|trusted ?(html|script)/i.test(message.text())) problems.push(message.text());
  });
  try {
    if (appless) {
      problems.push(...(await openWithoutApp(page, base + route, appless)));
    } else {
      await page.goto(base + route, { waitUntil: "load" });
      await page.locator("#root > :not(.prerender):not(.entry-press)").first().waitFor({ state: "attached" });
    }
    await page.evaluate(() => document.fonts.ready);
    if (visit) problems.push(...(await visit(page)));

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    if (overflow > 0) problems.push(`the page scrolls sideways by ${overflow}px`);

    await page.evaluate(AXE);
    const { violations } = await page.evaluate(
      (tags) => /** @type {any} */ (window).axe.run(document, { runOnly: tags, rules: { region: { enabled: true } }, resultTypes: ["violations"] }),
      WCAG,
    );
    for (const { id, help, nodes } of violations) {
      const fresh = nodes.filter((node) => !isKnown(id, node));
      if (fresh.length === 0) continue;
      const where = fresh.slice(0, 3).map((node) => node.target.join(" ")).join(", ");
      problems.push(`${id}: ${help} (${fresh.length}: ${where})`);
    }
  } catch (error) {
    problems.push(error.message.split("\n")[0]);
  } finally {
    await context.close();
  }
  return problems;
}

const { chromium, webkit } = await loadPlaywright();
const { url, close } = await serve("dist");
const browser = WEBKIT
  ? await webkit.launch()
  : await chromium.launch({
      executablePath: chromeExecutable(),
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    });

let failed = 0;
/* Without a graphics card a magnified page can take the browser most of a
   minute to draw, and a page open beside it then turns too slowly to pass. So
   the pinch goes last, with the browser to itself. */
const goesAlone = (/** @type {typeof jobs[number]} */ { visit }) => visit === pinchMagnifies;
const run = (queue, atOnce) => Promise.all(
  Array.from({ length: atOnce }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const problems = await check(browser, url, job);
      failed += problems.length > 0 ? 1 : 0;
      console.log(`${problems.length ? "✗" : "✓"} ${job.name} ${job.route}`);
      for (const problem of new Set(problems)) console.log(`    ${problem}`);
    }
  }),
);
await run(jobs.filter((job) => !goesAlone(job)), 3);
await run(jobs.filter(goesAlone), 1);
await browser.close();
await close();
console.log(failed ? `${failed} of ${jobs.length} checks failed` : `${jobs.length} checks passed`);
process.exitCode = failed ? 1 : 0;
