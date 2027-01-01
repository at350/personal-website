/* Which page faces each moment of the book shows.
   The canvas draws captured faces, never live ones, so these lists are what
   has to be captured before the book can open, turn, burn or drift. */

import { FACES, type PageSide } from "@/magazine/folio";
import { createRiffleTransition } from "@/magazine/riffle";

export const pageKey = (spread: number, side: PageSide) => `${spread}:${side}`;

/* The readable-face sequence lives in folio.ts so the book, the capture farm,
   and the single-page reader all rasterize and turn the same eighteen faces. */
export const ALL_PAGE_KEYS: readonly string[] = FACES.map((face) =>
  pageKey(face.spread, face.side),
);

/** Only faces that exist, each once, in reading order. */
function printed(keys: readonly string[]): string[] {
  const wanted = new Set(keys);
  return ALL_PAGE_KEYS.filter((key) => wanted.has(key));
}

/** The resting book: both faces of a spread, one for either cover. */
export function spreadFaces(spread: number): string[] {
  return printed([pageKey(spread, "verso"), pageKey(spread, "recto")]);
}

/** A turn from one spread to another. An adjacent one lifts a single leaf,
    whose two sides belong to the spreads it joins; a longer jump also flies
    the leaves the riffle picks from the sheets between them. */
export function turnFaces(from: number, to: number): string[] {
  const flying = createRiffleTransition(from, to)?.visibleSheets ?? [];
  return printed([
    ...spreadFaces(from),
    ...spreadFaces(to),
    ...flying.flatMap((sheet) => [
      pageKey(sheet, "recto"),
      pageKey(sheet + 1, "verso"),
    ]),
  ]);
}

/** Ignite burns down through both stacks: every verso up to the open spread
    and every recto from it on. */
export function igniteFaces(spread: number): string[] {
  return FACES.filter((face) =>
    face.side === "verso" ? face.spread <= spread : face.spread >= spread,
  ).map((face) => pageKey(face.spread, face.side));
}

/** Every face, nearest to `spread` first. Pages ahead come before pages the
    same distance behind: an issue is mostly read forwards. */
export function facesByDistance(spread: number): string[] {
  const rank = (face: number) => {
    const away = face - spread;
    return away > 0 ? away * 2 - 1 : -away * 2;
  };
  return FACES.map((face) => ({
    key: pageKey(face.spread, face.side),
    rank: rank(face.spread),
  }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ key }) => key);
}
