// @vitest-environment node
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { projects } from "@/lib/content";

/* The right-sized files the repo carries — the project tiles and the media
   baseline's thumbnails — are held to the rule that made them: a sibling
   fills its slot's largest footprint and sits beside the original it came
   from. A project's also has to show the same picture: replacing an artwork
   without remaking its sibling (scripts/right-size-project-tiles.mjs --force)
   fails here. */

interface RightSize {
  footprintPixels: (cssPixels: number) => number;
  rightSize: (options: {
    dir: URL;
    fileName: string;
    box: { width: number; height?: number };
  }) => Promise<{ fileName: string | null }>;
}
const lib = (await import(
  /* @vite-ignore */
  pathToFileURL(join(process.cwd(), "scripts", "lib", "right-size.mjs")).href
)) as RightSize;

const SIBLING = /\.w\d+\.webp$/;

/** Pixel size as the browser shows it: EXIF orientation applied. */
async function dimensions(file: string) {
  const { width, height, orientation } = await sharp(file).metadata();
  if (!width || !height) throw new Error(`${file}: no dimensions`);
  return (orientation ?? 1) >= 5
    ? { width: height, height: width }
    : { width, height };
}

/** Mean absolute difference per channel, 0–255, between a sibling and its
    original resized to the same pixels, both on white paper: what lies under
    a clear pixel is nobody's business. WebP at the helper's quality lands
    under 3; another picture, or another palette, lands far above. */
async function difference(original: string, sibling: string) {
  const { width, height } = await sharp(sibling).metadata();
  const [a, b] = await Promise.all([
    sharp(original)
      .rotate()
      .resize({ width, height, fit: "fill", kernel: "lanczos3" })
      .flatten({ background: "#fff" })
      .raw()
      .toBuffer(),
    sharp(sibling).flatten({ background: "#fff" }).raw().toBuffer(),
  ]);
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i]! - b[i]!);
  return sum / a.length;
}
const SAME_PICTURE = 4;

/** The file the sizing rule picks for a slot: a sibling, or the original where
    that is no bigger than it has to be. */
async function rightFile(folder: string, original: string, box: { width: number; height: number }) {
  const scratch = mkdtempSync(join(tmpdir(), "right-sized-"));
  try {
    copyFileSync(join(folder, original), join(scratch, original));
    const dir = pathToFileURL(`${scratch}/`);
    return (await lib.rightSize({ dir, fileName: original, box })).fileName ?? original;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// Decoding and comparing a few dozen images: quick on a laptop, slower on the
// shared CI runner. The budget is for that runner.
describe("right-sized files in the repo", { timeout: 120_000 }, () => {
  const withArt = projects.filter((project) => project.image);
  it.each(withArt.map((project) => [project.id, project] as const))(
    "gives %s a file as large as its plate, and no larger",
    async (id, { image, featureOrder }) => {
      const tile = { width: lib.footprintPixels(125), height: lib.footprintPixels(128) };
      const folder = join(process.cwd(), "public", dirname(image!.src));
      const used = basename(image!.src);
      const stem = (name: string) => name.replace(SIBLING, "").replace(/\.[a-z0-9]+$/i, "");
      const original = readdirSync(folder).find(
        (name) => stem(name) === stem(used) && !SIBLING.test(name),
      );
      expect(original, `${id}: its original is gone`).toBeDefined();

      // Features also fill the 588-px well plate.
      const right = featureOrder === undefined ? await rightFile(folder, original!, tile) : original;
      expect(
        used,
        `${id}: run \`node scripts/right-size-project-tiles.mjs\` and put the file it names in content.ts`,
      ).toBe(right);
      if (used === original) return;

      const made = await dimensions(join(folder, used));
      expect(made.width, id).toBeGreaterThanOrEqual(tile.width);
      expect(made.height, id).toBeGreaterThanOrEqual(tile.height);
      expect(
        await difference(join(folder, original!), join(folder, used)),
        `${id}: another picture than ${original}; run the script with --force`,
      ).toBeLessThan(SAME_PICTURE);
    },
  );

  // These arrive from feeds without a person looking, and this file gates every
  // deploy, so nothing here depends on what is in a picture.
  it("points oversized media thumbs at a 640-px sibling of the original beside it", async () => {
    const thumbs = join(process.cwd(), "public", "media", "thumbs");
    const mirrored = existsSync(thumbs) ? readdirSync(thumbs) : [];
    const snapshot = JSON.parse(
      readFileSync(join(process.cwd(), "src", "lib", "media", "live.json"), "utf8"),
    ) as { items: { id: string; image?: { src: string } }[] };

    for (const item of snapshot.items) {
      const src = item.image?.src ?? "";
      if (!src.startsWith("/media/thumbs/")) continue;
      const file = src.slice("/media/thumbs/".length);
      expect(mirrored, item.id).toContain(file);
      if (!SIBLING.test(file)) continue;

      const hash = file.slice(0, 12);
      const original = mirrored.find(
        (name) => name.startsWith(`${hash}.`) && !SIBLING.test(name),
      );
      expect(original, `${item.id}: original kept`).toBeDefined();
      const source = await dimensions(join(thumbs, original!));
      expect(source.width, item.id).toBeGreaterThan(lib.footprintPixels(166));
      expect((await dimensions(join(thumbs, file))).width, item.id).toBe(
        lib.footprintPixels(166),
      );
    }
  });
});
