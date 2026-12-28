/* What a printed page asks the browser to fetch before anything has laid it
   out: the fonts and pictures of the pages it opens on. A phone opens on the
   first page of the spread and hears about that page alone; the book opens on
   both, and the facing page's files are marked for it. */

import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { FACES, SPREADS, type FaceDef } from "@/magazine/folio";
import { PageFace } from "@/magazine/PageFace";
import { BOOK_MIN_WIDTH } from "@/magazine/viewMode";
import { routerBasename, withBasePath } from "@/lib/basePath";
/* The client build and this one hash these to the same name; the press checks
   that every file it asks for is there. */
import newsreader from "@fontsource/newsreader/files/newsreader-latin-400-normal.woff2?url";
import newsreaderItalic from "@fontsource/newsreader/files/newsreader-latin-400-italic.woff2?url";

/** Who gets the book, as autoMode answers it without a stored preference. A
    wrong guess costs a late or an unused file, never a different page. */
const BOOK = ` media="(min-width: ${BOOK_MIN_WIDTH}px) and (hover: hover) and (pointer: fine)"`;

/* ---- fonts ------------------------------------------------------------- */

const file = (name: string) => withBasePath(`/fonts/${name}.woff2`);
const TANKER = file("Tanker-Regular");
const ZODIAK = file("Zodiak-Variable");
const MITTEL = file("ApfelGrotezk-Mittel");
const FETT = file("ApfelGrotezk-Fett");

/** Something on every page of the issue is set in these. */
const EVERY_PAGE = [file("ServerMono-Regular"), newsreader];
/** The book's own furniture: its loader and its controls. */
const EVERY_BOOK = [TANKER, MITTEL];

/** What else a spread is set in: its first page, then its facing page. Fonts
    are otherwise asked for only once laid-out text needs one, a round trip
    after the stylesheet. */
const SPREAD_FONTS: Record<string, readonly [first: string[], facing?: string[]]> = {
  cover: [[TANKER, MITTEL]],
  contents: [[TANKER, MITTEL, newsreaderItalic]],
  letter: [[ZODIAK, file("Zodiak-VariableItalic")]],
  profile: [[ZODIAK]],
  features: [[TANKER, file("ApfelGrotezk-Regular")], [FETT]],
  resume: [[TANKER, MITTEL, newsreaderItalic]],
  library: [[TANKER, MITTEL]],
  dispatches: [[TANKER, ZODIAK, newsreaderItalic]],
  letters: [[ZODIAK, MITTEL, FETT]],
};
/** All that a page standing alone is set in. A case study has no mono type. */
const ARTICLE_FONTS = {
  article: [...EVERY_PAGE, ZODIAK, newsreaderItalic],
  case: [newsreader, TANKER, ZODIAK, file("ApfelGrotezk-Regular")],
};
/** A spread by its number, or one of the pages that stand alone. */
type Opening = number | keyof typeof ARTICLE_FONTS;

const fontLink = (href: string, media = "") =>
  `<link rel="preload" as="font" type="font/woff2" crossorigin="" href="${href}"${media}/>`;

/** The fonts of the spread, or the article, a page opens on. */
export function fontLinks(opening: Opening): string {
  if (typeof opening === "string") {
    return ARTICLE_FONTS[opening].map((href) => fontLink(href)).join("");
  }
  const [first, facing = []] = SPREAD_FONTS[SPREADS[opening]!.id] ?? [[]];
  const everyone = [...EVERY_PAGE, ...first];
  const book = [...EVERY_BOOK, ...facing].filter((href) => !everyone.includes(href));
  return [
    ...everyone.map((href) => fontLink(href)),
    ...book.map((href) => fontLink(href, BOOK)),
  ].join("");
}

/* ---- pictures ---------------------------------------------------------- */

/** React writes a preload link for every eager <img> ahead of the tree. */
const HOISTED = /^(?:<link rel="preload" as="image"[^>]*>)+/;

/** The links React wrote for the eager pictures of a printed page. */
export const hoistedPictures = (html: string) => HOISTED.exec(html)?.[0] ?? "";

const picturesOn = ({ spread, side }: FaceDef) =>
  hoistedPictures(
    renderToString(
      <StaticRouter basename={routerBasename()} location={withBasePath("/")}>
        <PageFace spread={spread} side={side} mode="book" />
      </StaticRouter>,
    ),
  );

/** The pictures on the spread a page opens on. */
export function pictureLinks(spread: number): string {
  return FACES.filter((face) => face.spread === spread)
    .map(picturesOn)
    .map((links, page) => (page === 0 ? links : links.replaceAll("/>", `${BOOK}/>`)))
    .join("");
}
