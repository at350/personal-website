// Right-sizes the project artwork the book only ever shows as a small tile.
//
// The Projects opener lays every project's artwork out in a four-column
// strip: each tile is about 125 × 128 CSS px in the 640-px page
// (.proj-count__plate, projects.css), cover-cropped. The two featured
// projects also fill a 588-px plate in the feature well and use their full
// files; the rest appear nowhere else, so a 1536-px study is forty times the
// pixels its tile can show. Each of those gets a WebP sibling that fills the
// tile at its largest footprint (scripts/lib/right-size.mjs), and
// src/lib/content.ts points at the sibling. The original stays beside it.
//
//   node scripts/right-size-project-tiles.mjs           make missing siblings
//   node scripts/right-size-project-tiles.mjs --force   remake them all — run
//                                                        this after replacing
//                                                        an artwork file
//
// The projects come from content.ts itself. Where it points at another file
// than it should (a new project's original, or a project that has become a
// feature), this says which one to put there and exits 1.
// tests/rightSizedAssets.test.ts holds content.ts to the same answer.

import { readdir, unlink } from "node:fs/promises";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { footprintPixels, rightSize } from "./lib/right-size.mjs";

const ROOT = new URL("../", import.meta.url);
/** The opener tile, in CSS px in the 640-px page layout. */
const TILE_CSS = { width: 125, height: 128 };
const SIBLING = /\.w\d+\.webp$/;

const box = {
  width: footprintPixels(TILE_CSS.width),
  height: footprintPixels(TILE_CSS.height),
};
const stem = (fileName) => fileName.replace(SIBLING, "").replace(/\.[a-z0-9]+$/i, "");

async function readProjects() {
  const vite = await createServer({
    root: fileURLToPath(ROOT),
    configFile: false,
    logLevel: "error",
    appType: "custom",
    server: { middlewareMode: true, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    return (await vite.ssrLoadModule("/src/lib/content.ts")).projects;
  } finally {
    await vite.close();
  }
}

/** Every project with artwork, and the original that artwork came from. */
async function readArtwork() {
  const artwork = [];
  for (const { id, image, featureOrder } of await readProjects()) {
    if (!image) continue;
    const slash = image.src.lastIndexOf("/") + 1;
    const [folder, used] = [image.src.slice(0, slash), image.src.slice(slash)];
    const dir = new URL(`public${folder}`, ROOT);
    const beside = (await readdir(dir)).filter((name) => stem(name) === stem(used));
    const original = beside.find((name) => !SIBLING.test(name));
    if (!original) throw new Error(`${id}: public${folder} has no original for ${used}`);
    artwork.push({
      id,
      folder,
      dir,
      used,
      original,
      siblings: beside.filter((name) => SIBLING.test(name)),
      featured: featureOrder !== undefined,
    });
  }
  return artwork;
}

const artwork = await readArtwork();
if (process.argv.includes("--force")) {
  for (const { dir, siblings } of artwork) {
    for (const name of siblings) await unlink(new URL(name, dir));
  }
}

for (const { id, folder, dir, used, original, featured } of artwork) {
  const { fileName, written, reason } = featured
    ? { reason: "featured" }
    : await rightSize({ dir, fileName: original, box });
  const right = fileName ?? original;
  console.log(
    fileName
      ? `${id}: ${original} -> ${fileName}${written ? "" : " (already there)"}`
      : `${id}: ${original} as it is (${reason})`,
  );
  if (used !== right) {
    console.log(`  now point its image in src/lib/content.ts at ${folder}${right}`);
    process.exitCode = 1;
  }
}
