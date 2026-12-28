/* One page face → a canvas, the short way.

   html-to-image knows nothing about the page it is handed, so it copies every
   computed property of every element into a clone and rebuilds each stylesheet's
   fonts per capture. This site knows its pages: a face is styled by the site's
   own stylesheets and inline styles, nothing else. So the SVG image here simply
   carries those stylesheets, the clone is one native `cloneNode`, and the
   browser lays the page out inside the image exactly as it did in the document.
   That is several times less work per face, and it lands closer to the live
   page too: html-to-image pins every box to its rounded computed size, which
   nudges whole lines and pictures by a pixel.

   Five things differ inside an SVG image, and are settled before it is built:
   - Nothing external loads there, so fonts and pictures travel as data URLs.
   - WebKit says an image has loaded while its fonts are still being read, and
     draws the page in stand-ins. It is given the fonts beforehand, in an image
     of their own (`fontsAtHand`).
   - WebKit starts on a picture the first time it is drawn and shows the page
     without it, unless the picture asks to be decoded there and then.
   - Its viewport is the face, not the window. Viewport units and media
     conditions are resolved against the window first; container units need
     nothing, because a face is its own container.
   - Selectors may reach above the face (`html.js`, `[data-capture-farm]`), so
     its ancestors come along as empty shells that generate no box.

   A font or a picture that cannot be fetched, or takes too long, is left out,
   as the page itself leaves it out, and the caller hears of it. Anything else
   that goes wrong throws, and the caller falls back to html-to-image
   (pageTextures.tsx). So does a page that something else has restyled
   (`isRestyled`). */

export interface FaceRasterOptions {
  width: number;
  height: number;
  pixelRatio: number;
  backgroundColor: string;
  /** Stands in for a picture whose bytes cannot be fetched. */
  imagePlaceholder: string;
  /** Hears of every font and picture the face had to be drawn without, with the
      file itself where that may still come. */
  onMissing?: (file?: Promise<string>) => void;
}

const XHTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const SVG_URL_PREFIX = "data:image/svg+xml;charset=utf-8,";

/* ————— Stylesheets ————— */

/** One @font-face rule, split around its source so the (large, already
    URL-safe) font data never passes through an encoder. */
export interface FontFaceRule {
  family: string;
  italic: boolean;
  weight: readonly [number, number];
  /** Unicode ranges the rule covers, or null for everything. */
  ranges: readonly (readonly [number, number])[] | null;
  url: string;
  before: string;
  after: string;
}

export interface FaceStylesheet {
  /** CSS text with every @media condition left as a numbered hole. */
  css: string;
  conditions: string[];
  fonts: FontFaceRule[];
}

const unquote = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, "$2");

function descriptor(rule: string, name: string): string | null {
  const match = new RegExp(`(?:^|[{;\\s])${name}\\s*:\\s*([^;}]+)`, "i").exec(rule);
  return match ? match[1]!.trim() : null;
}

function parseWeight(value: string | null): readonly [number, number] {
  if (!value) return [400, 400];
  const numbers = value
    .replace(/\bnormal\b/g, "400")
    .replace(/\bbold\b/g, "700")
    .split(/\s+/)
    .map(Number)
    .filter(Number.isFinite);
  if (numbers.length === 0) return [400, 400];
  return [Math.min(...numbers), Math.max(...numbers)];
}

function parseRanges(value: string | null): FontFaceRule["ranges"] {
  if (!value) return null;
  return value.split(",").map((part) => {
    const range = part.trim().replace(/^u\+/i, "");
    if (range.includes("?")) {
      return [
        parseInt(range.replace(/\?/g, "0"), 16),
        parseInt(range.replace(/\?/g, "f"), 16),
      ] as const;
    }
    const [from, to = from] = range.split("-");
    return [parseInt(from!, 16), parseInt(to!, 16)] as const;
  });
}

function parseFontFace(rule: string, baseUrl: string): FontFaceRule | null {
  const family = descriptor(rule, "font-family");
  const source = /url\(\s*(["']?)([^"')]+)\1\s*\)/.exec(rule);
  if (!family || !source) return null;
  const at = source.index;
  return {
    family: unquote(family).toLowerCase(),
    italic: /italic|oblique/i.test(descriptor(rule, "font-style") ?? ""),
    weight: parseWeight(descriptor(rule, "font-weight")),
    ranges: parseRanges(descriptor(rule, "unicode-range")),
    url: new URL(source[2]!, baseUrl).href,
    before: `${rule.slice(0, at)}url("`,
    after: `")${rule.slice(at + source[0].length)}`,
  };
}

/** Lifts the fonts and media conditions out of one stylesheet's text. */
export function parseStylesheet(text: string, baseUrl: string): FaceStylesheet {
  const fonts: FontFaceRule[] = [];
  const conditions: string[] = [];
  const css = text
    .replace(/\/\*[^]*?\*\//g, "")
    .replace(/@charset[^;]*;/gi, "")
    .replace(/@font-face\s*\{[^}]*\}/gi, (rule) => {
      const font = parseFontFace(rule, baseUrl);
      if (font) fonts.push(font);
      return "";
    })
    .replace(/@media([^{;]+)\{/gi, (_, condition: string) => {
      conditions.push(condition.trim());
      return `@media ${mediaHole(conditions.length - 1)}{`;
    });
  return { css, conditions, fonts };
}

const mediaHole = (index: number) => `--media-${index}--`;

/** The stylesheet as the window currently applies it: media conditions
    answered, viewport lengths in pixels. */
export function resolveStylesheet(
  sheet: Pick<FaceStylesheet, "css" | "conditions">,
  viewport: { width: number; height: number },
  matches: (condition: string) => boolean,
): string {
  const unit: Record<string, number> = {
    w: viewport.width,
    i: viewport.width,
    h: viewport.height,
    b: viewport.height,
    min: Math.min(viewport.width, viewport.height),
    max: Math.max(viewport.width, viewport.height),
  };
  return sheet.css
    .replace(/--media-(\d+)--/g, (_, index: string) =>
      matches(sheet.conditions[Number(index)]!) ? "all" : "not all",
    )
    .replace(
      /(^|[^\w#.-])(-?(?:\d+\.?\d*|\.\d+))[dsl]?v(min|max|w|h|i|b)\b/g,
      (_, before: string, amount: string, axis: string) =>
        `${before}${(Number(amount) * unit[axis]!) / 100}px`,
    );
}

/** A request that stalls this long has failed, and the next try asks afresh. */
const STALLED = 15_000;

/** The page has fetched nearly everything a face needs already. */
async function fetchCached(url: string): Promise<Response> {
  const response = await fetch(url, {
    cache: "force-cache",
    signal: AbortSignal.timeout?.(STALLED),
  });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}

/** The rules as the browser holds them, or none where it will not say: a sheet
    from elsewhere (a browser extension's) may keep them to itself. */
function rulesOf(sheet: CSSStyleSheet): string {
  try {
    return Array.from(sheet.cssRules, (rule) => rule.cssText).join("\n");
  } catch {
    return "";
  }
}

/** The page's own stylesheets come from the cache the page just filled. */
async function sheetText(sheet: CSSStyleSheet): Promise<string> {
  const text = sheet.href
    ? await fetchCached(sheet.href).then(
        (response) => response.text(),
        () => rulesOf(sheet),
      )
    : sheet.ownerNode?.textContent || rulesOf(sheet);
  const media = sheet.media.mediaText;
  return media ? `@media ${media}{${text}}` : text;
}

const pageSheets = (): CSSStyleSheet[] =>
  [...document.styleSheets, ...(document.adoptedStyleSheets ?? [])].filter(
    (sheet) => !sheet.disabled,
  );

/** What the sheets are made of: a new, edited or re-ordered one reads afresh. */
const sheetSignature = (sheets: readonly CSSStyleSheet[]) =>
  sheets
    .map((sheet) =>
      [
        sheet.media.mediaText,
        sheet.href ?? sheet.ownerNode?.textContent ?? sheet.cssRules.length,
      ].join("|"),
    )
    .join("\n");

let readSheets: { signature: string; sheet: Promise<FaceStylesheet> } | null = null;

/** Every stylesheet on the page, in cascade order, read once. */
function pageStylesheet(): Promise<FaceStylesheet> {
  const sheets = pageSheets();
  const signature = sheetSignature(sheets);
  if (readSheets?.signature === signature) return readSheets.sheet;
  const sheet = Promise.all(sheets.map(sheetText)).then((texts) => {
    const whole: FaceStylesheet = { css: "", conditions: [], fonts: [] };
    texts.forEach((text, index) => {
      const parsed = parseStylesheet(text, sheets[index]!.href ?? document.baseURI);
      const offset = whole.conditions.length;
      whole.css += parsed.css.replace(/--media-(\d+)--/g, (_, n: string) =>
        mediaHole(offset + Number(n)),
      );
      whole.conditions.push(...parsed.conditions);
      whole.fonts.push(...parsed.fonts);
    });
    return whole;
  });
  readSheets = { signature, sheet };
  sheet.catch(() => {
    if (readSheets?.sheet === sheet) readSheets = null;
  });
  return sheet;
}

const escapeText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

let resolved: { sheet: FaceStylesheet; key: string; css: string } | null = null;

/** The resolved stylesheet, ready to drop into the image's URL. */
function encodedStylesheet(sheet: FaceStylesheet): string {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const answers = sheet.conditions.map(
    (condition) => window.matchMedia(condition).matches,
  );
  const key = `${viewport.width}x${viewport.height}|${answers.map(Number).join("")}`;
  if (resolved?.sheet !== sheet || resolved.key !== key) {
    let next = 0;
    const css = resolveStylesheet(sheet, viewport, () => answers[next++]!);
    resolved = { sheet, key, css: encodeURIComponent(escapeText(css)) };
  }
  return resolved.css;
}

/* ————— Fonts ————— */

export interface FontUse {
  /** Lower-cased family list, in fallback order. */
  families: readonly string[];
  italic: boolean;
  weight: number;
}

/** Which @font-face rules a page can draw with. Close calls are all kept: the
    image's own font matching has the last word, this only drops the rules it
    could not possibly pick. */
export function fontsInUse(
  fonts: readonly FontFaceRule[],
  uses: readonly FontUse[],
  characters: ReadonlySet<number>,
): FontFaceRule[] {
  const kept = new Set<FontFaceRule>();
  for (const { families, italic, weight } of uses) {
    for (const family of families) {
      const ofFamily = fonts.filter((font) => font.family === family);
      const sameSlant = ofFamily.filter((font) => font.italic === italic);
      const candidates = sameSlant.length > 0 ? sameSlant : ofFamily;
      const exact = candidates.filter(
        (font) => font.weight[0] <= weight && weight <= font.weight[1],
      );
      for (const font of exact.length > 0 ? exact : candidates) kept.add(font);
    }
  }
  return fonts.filter((font) => {
    if (!kept.has(font)) return false;
    if (!font.ranges) return true;
    for (const code of characters) {
      if (font.ranges.some(([from, to]) => from <= code && code <= to)) return true;
    }
    return false;
  });
}

const PSEUDO_ELEMENTS = ["::before", "::after"] as const;

function readFontUse(style: CSSStyleDeclaration): FontUse {
  return {
    families: style.fontFamily.split(",").map((name) => unquote(name).toLowerCase()),
    italic: style.fontStyle !== "normal",
    weight: Number(style.fontWeight) || 400,
  };
}

/** Every font the face asks for, and every character it draws. An element
    without text of its own counts too: its font still sets the height of the
    line a picture or a barcode sits on. */
function readText(face: HTMLElement): { uses: FontUse[]; characters: Set<number> } {
  const uses = new Map<string, FontUse>();
  // A line's height comes from the first font that has a space.
  let text = ` ${face.textContent ?? ""}`;
  const note = (style: CSSStyleDeclaration) => {
    const key = `${style.fontFamily}|${style.fontStyle}|${style.fontWeight}`;
    if (!uses.has(key)) uses.set(key, readFontUse(style));
  };
  for (const element of [face, ...Array.from(face.querySelectorAll("*"))]) {
    note(window.getComputedStyle(element));
    for (const pseudo of PSEUDO_ELEMENTS) {
      const style = window.getComputedStyle(element, pseudo);
      if (style.content === "none" || style.content === "normal") continue;
      note(style);
      text += style.content;
    }
  }
  // Both cases, since `text-transform` may draw the other one.
  const characters = new Set<number>();
  for (const character of text + text.toUpperCase() + text.toLowerCase()) {
    characters.add(character.codePointAt(0)!);
  }
  return { uses: Array.from(uses.values()), characters };
}

/* ————— Data URLs ————— */

const dataUrls = new Map<string, Promise<string>>();
/** When each of them was asked for. */
const askedAt = new Map<string, number>();

/** How long a face waits for one of its files. Past this it is drawn without,
    and the reader gets a book that opens and turns. The file is still on its
    way, and the page is drawn again when it lands (pageTextures.tsx). */
const PATIENCE = 5_000;

/** `loading`, given up on once `url` was asked for PATIENCE ago. Counted from
    then, and not from now, so the faces that share a font that is stuck do not
    each wait for it in turn. */
function inGoodTime(url: string, loading: Promise<string>): Promise<string> {
  return new Promise((resolve, reject) => {
    const asked = askedAt.get(url) ?? performance.now();
    const timer = setTimeout(
      () => reject(new Error(`Still waiting for ${url}`)),
      Math.max(0, asked + PATIENCE - performance.now()),
    );
    loading.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** A resource as a base64 data URL. Failures are forgotten, so a later
    capture tries again. */
function fetchDataUrl(url: string): Promise<string> {
  if (url.startsWith("data:")) return Promise.resolve(url);
  const known = dataUrls.get(url);
  if (known) return known;
  const loading = (async () => {
    const blob = await (await fetchCached(url)).blob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  })();
  dataUrls.set(url, loading);
  askedAt.set(url, performance.now());
  loading.catch(() => dataUrls.delete(url));
  return loading;
}

const encodedFonts = new Map<FontFaceRule, Promise<string>>();

/** A font's rule as it goes into an image's URL. */
const encodeRule = (before: string, data: string, after: string) =>
  encodeURIComponent(escapeText(before)) + data + encodeURIComponent(escapeText(after));

function encodeFont(font: FontFaceRule): Promise<string> {
  const known = encodedFonts.get(font);
  if (known) return known;
  const encoding = fetchDataUrl(font.url).then((data) =>
    encodeRule(font.before, data, font.after),
  );
  encodedFonts.set(font, encoding);
  encoding.catch(() => encodedFonts.delete(font));
  return encoding;
}

/* ————— Fonts in WebKit —————
   There, an image's `load` does not wait for its fonts, and nothing says when
   they are in. But a font one image has loaded is there for the next from the
   start. So every font first goes into a small image that draws one character
   in it, invisible until the font arrives: once that shows, a page can be
   drawn. */

/** Each character has a square this wide. */
const SAMPLE = 16;
/** After three seconds the browser shows a stand-in instead of nothing. */
const STAND_IN = 3_000;

/** Every font given to WebKit, and whether it arrived. The image is kept: the
    browser remembers a font for as long as something uses it. */
const samples = new Map<FontFaceRule, Promise<HTMLImageElement | null>>();

/** A character the font has, of those the page draws. Letters and digits come
    first, as they surely leave a mark. */
export function sampleCharacter(
  font: Pick<FontFaceRule, "ranges">,
  characters: ReadonlySet<number>,
): string | null {
  const covered = Array.from(characters)
    .filter((code) => font.ranges?.some(([from, to]) => from <= code && code <= to) ?? true)
    .map((code) => String.fromCodePoint(code));
  return (
    covered.find((character) => /[\p{L}\p{N}]/u.test(character)) ??
    covered.find((character) => /[\p{P}\p{S}]/u.test(character)) ??
    null
  );
}

/** Draws the character until it shows. */
async function shows(sample: HTMLImageElement): Promise<boolean> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SAMPLE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return true;
  for (const start = performance.now(); performance.now() - start < STAND_IN; ) {
    context.drawImage(sample, 0, 0);
    const { data } = context.getImageData(0, 0, SAMPLE, SAMPLE);
    if (data.some((value) => value > 0)) return true;
    await new Promise((resolve) => setTimeout(resolve, 4));
  }
  return false;
}

/** Gives WebKit one font, and resolves once it can draw with it. */
function sampleFont(font: FontFaceRule, character: string): Promise<HTMLImageElement | null> {
  const known = samples.get(font);
  if (known) return known;
  const unseen = (part: string) => part.replace(/(font-display\s*:\s*)[\w-]+/i, "$1block");
  const sampling = (async () => {
    const data = await fetchDataUrl(font.url);
    const type = `${font.italic ? "italic " : ""}${font.weight[0]} 12px '${font.family}'`;
    const image = await loadImage(
      SVG_URL_PREFIX +
        encodeURIComponent(
          `<svg xmlns="${SVG_NAMESPACE}" width="${SAMPLE}" height="${SAMPLE}"><style>`,
        ) +
        encodeRule(unseen(font.before), data, unseen(font.after)) +
        encodeURIComponent(
          `</style><text x="2" y="12" style="${escapeText(`font:${type}`)}">${escapeText(character)}</text></svg>`,
        ),
    );
    return (await shows(image)) ? image : null;
  })().catch(() => null);
  samples.set(font, sampling);
  // A font that did not make it gets another chance with the next page.
  void sampling.then((image) => {
    if (!image) samples.delete(font);
  });
  return sampling;
}

/** Resolves once an image can draw with these fonts from the start. False if
    one of them did not arrive. */
async function fontsAtHand(
  fonts: readonly FontFaceRule[],
  characters: ReadonlySet<number>,
): Promise<boolean> {
  if (!navigator.vendor.startsWith("Apple")) return true;
  const arrived = await Promise.all(
    fonts.map((font) => {
      const character = sampleCharacter(font, characters);
      return character === null || sampleFont(font, character);
    }),
  );
  return arrived.every(Boolean);
}

/* ————— The clone ————— */

const URL_IN_STYLE = /url\(\s*(["']?)([^"')]+)\1\s*\)/g;

/** Whether none of a picture is on its page. The image ends at the page's edges,
    and most of the library's wall runs on below them. */
export function isOffPage(picture: Element, page: DOMRect): boolean {
  // Nothing measured, nothing to leave out.
  if (page.width === 0) return false;
  const { left, top, right, bottom } = picture.getBoundingClientRect();
  return (
    right <= page.left || left >= page.right || bottom <= page.top || top >= page.bottom
  );
}

/** Clones the face inside boxless copies of its ancestors. Pictures to fetch
    become numbered references, so their data can be spliced into the finished
    URL without being serialized or encoded along the way. Ones already inline
    stay as they are: their data may need the escaping.
    The clone belongs to a document no window shows, where an image loads
    nothing: in this one the browser would go and ask the server for each
    reference as if it were a file. */
function cloneFace(
  face: HTMLElement,
  imagePlaceholder: string,
): { root: HTMLElement; pictures: string[] } {
  const inert = document.implementation.createHTMLDocument("");
  const clone = inert.importNode(face, true);
  const pictures: string[] = [];
  const reference = (url: string) => {
    let index = pictures.indexOf(url);
    if (index < 0) index = pictures.push(url) - 1;
    return pictureReference(index);
  };

  const live = face.querySelectorAll("img");
  const page = face.getBoundingClientRect();
  clone.querySelectorAll("img").forEach((image, index) => {
    const picture = live[index]!;
    if (isOffPage(picture, page)) {
      // All it has to do is hold its place.
      const { width, height } = window.getComputedStyle(picture);
      image.style.width = width;
      image.style.height = height;
      image.setAttribute("src", imagePlaceholder);
    } else {
      const source = picture.currentSrc || picture.src;
      image.setAttribute("src", source.startsWith("data:") ? source : reference(source));
    }
    for (const name of ["srcset", "sizes", "loading", "fetchpriority"]) {
      image.removeAttribute(name);
    }
    image.setAttribute("decoding", "sync");
  });
  clone.querySelectorAll("picture > source").forEach((source) => source.remove());
  for (const element of [clone, ...Array.from(clone.querySelectorAll("[style*='url']"))]) {
    const style = element.getAttribute("style");
    if (!style?.includes("url(")) continue;
    element.setAttribute(
      "style",
      style.replace(URL_IN_STYLE, (whole, _quote, url: string) =>
        url.startsWith("#") || url.startsWith("data:")
          ? whole
          : `url(${reference(new URL(url, document.baseURI).href)})`,
      ),
    );
  }

  let root = clone;
  for (let parent = face.parentElement; parent; parent = parent.parentElement) {
    const shell = inert.createElementNS(XHTML_NAMESPACE, parent.localName) as HTMLElement;
    for (const { name, value } of Array.from(parent.attributes)) {
      shell.setAttribute(name, value);
    }
    // Nothing the ancestor's box did (the farm's clip, its near-zero opacity)
    // survives this; what it passes down by inheritance does.
    shell.style.setProperty("display", "contents", "important");
    shell.appendChild(root);
    root = shell;
  }
  return { root, pictures };
}

const pictureReference = (index: number) => `face-picture-${index}-`;

/** The face as a self-contained SVG data URL. */
export async function faceImageUrl(
  face: HTMLElement,
  {
    width,
    height,
    imagePlaceholder,
    onMissing,
  }: Omit<FaceRasterOptions, "pixelRatio" | "backgroundColor">,
): Promise<string> {
  const sheet = await pageStylesheet();
  // Everything that reads the page happens in one go, so a capture never mixes
  // two moments of it.
  const { uses, characters } = readText(face);
  const { root, pictures } = cloneFace(face, imagePlaceholder);
  const css = encodedStylesheet(sheet);
  const markup = encodeURIComponent(new XMLSerializer().serializeToString(root));

  const orGoWithout = (url: string, loading: Promise<string>, instead: string) =>
    inGoodTime(url, loading).catch(() => {
      onMissing?.(loading);
      return instead;
    });
  const wanted = fontsInUse(sheet.fonts, uses, characters);
  const [fonts, images] = await Promise.all([
    Promise.all(
      wanted.map((font) => orGoWithout(font.url, encodeFont(font), "")),
    ).then(async (rules) => {
      const fetched = wanted.filter((_, index) => rules[index] !== "");
      if (!(await fontsAtHand(fetched, characters))) onMissing?.();
      return rules;
    }),
    Promise.all(pictures.map((url) => orGoWithout(url, fetchDataUrl(url), imagePlaceholder))),
  ]);
  const body = markup.replace(/face-picture-(\d+)-/g, (_, index: string) => images[Number(index)]!);
  return (
    SVG_URL_PREFIX +
    encodeURIComponent(
      `<svg xmlns="${SVG_NAMESPACE}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><style>`,
    ) +
    fonts.join("") +
    css +
    encodeURIComponent(
      '</style><foreignObject x="0" y="0" width="100%" height="100%">',
    ) +
    body +
    encodeURIComponent("</foreignObject></svg>")
  );
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const fail = () => reject(new Error("The page image could not be read."));
    const timer = setTimeout(fail, STALLED);
    // `decode()` would also wait for a painted frame, and a tab opened in the
    // background does not get one.
    image.onload = () => {
      clearTimeout(timer);
      resolve(image);
    };
    image.onerror = fail;
    image.src = url;
  });
}

/** Whether the page is styled by something that keeps its rules to itself: a
    browser extension that changes every font, say, or the visitor's own
    stylesheet. The image would be without them, and the page would change its
    looks each time the paper moved. Such rules overrule even inline styles. */
function isRestyled(): boolean {
  // The system's own colours do as well, but no capture has those.
  if (window.matchMedia("(forced-colors: active)").matches) return false;
  const own = {
    fontFamily: "probe",
    color: "rgb(1, 2, 3)",
    backgroundColor: "rgb(4, 5, 6)",
  };
  const probe = document.createElement("p");
  probe.hidden = true;
  Object.assign(probe.style, own);
  document.body.append(probe);
  const { fontFamily, color, backgroundColor } = window.getComputedStyle(probe);
  probe.remove();
  return (
    fontFamily !== own.fontFamily ||
    color !== own.color ||
    backgroundColor !== own.backgroundColor
  );
}

/** Draws a page face to a fresh canvas at `pixelRatio`. */
export async function rasterizeFace(
  face: HTMLElement,
  options: FaceRasterOptions,
): Promise<HTMLCanvasElement> {
  const { width, height, pixelRatio, backgroundColor } = options;
  if (isRestyled()) throw new Error("The page is styled by more than its own stylesheets.");
  const image = await loadImage(await faceImageUrl(face, options));

  const canvas = document.createElement("canvas");
  canvas.width = width * pixelRatio;
  canvas.height = height * pixelRatio;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D context for the page canvas.");
  context.fillStyle = backgroundColor;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
