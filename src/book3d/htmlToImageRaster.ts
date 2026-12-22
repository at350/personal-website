/* The slow, careful way to rasterize a page face: html-to-image copies every
   computed style into its clone, so it assumes nothing about the page. The
   site's own rasterizer (faceRaster.ts) does the work everywhere it can; this
   is loaded only where that one fails, or steps aside because something it
   cannot read has restyled the page. */

import { toCanvas } from "html-to-image";
import { captureStyleProperties } from "./captureStyles";
import type { FaceRasterOptions } from "./faceRaster";

export async function rasterizeWithHtmlToImage(
  face: HTMLElement,
  options: FaceRasterOptions,
): Promise<HTMLCanvasElement> {
  // Only the properties anything on the page can set (captureStyles.ts);
  // undefined falls back to html-to-image copying every property.
  const includeStyleProperties = captureStyleProperties(face);
  const settings = {
    ...options,
    ...(includeStyleProperties ? { includeStyleProperties } : {}),
  };
  try {
    return await toCanvas(face, settings);
  } catch {
    // Remote thumbnails must never hold the book hostage. A second pass
    // preserves all typography and layout while omitting only failed images.
    return await toCanvas(face, {
      ...settings,
      filter: (node) => !(node instanceof HTMLImageElement),
    });
  }
}
