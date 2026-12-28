// Remote thumbnail hosts rarely send CORS headers (letterboxd's CDN sends
// none), and the book's capture farm must fetch image bytes to rasterize
// pages into turn textures. Mirroring thumbnails into public/ makes every
// image same-origin: the live wall, the captured textures, and the deployed
// site all read the same local file. A picture that cannot be had leaves its
// item on the one it was published with, or else on the remote URL — a broken
// mirror must never lose an item.
//
// A mirrored file is named for its source, `<hash>.<ext>`. An image wider
// than its plate can ever show gets a right-sized sibling, `<hash>.w640.webp`
// (see rightSizeThumbnails), and the item points at that; the original stays
// beside it.

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { fetchWithTimeout } from "./fetch.mjs";

export const THUMBS_DIR_URL = new URL("../../public/media/thumbs/", import.meta.url);
const THUMBS_PUBLIC_PATH = "/media/thumbs/";

const THUMB_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"]);
/** The hash every file mirrored from one source starts with. */
const THUMB_HASH = /^[0-9a-f]{12}(?=\.)/;
/** A right-sized sibling: `<hash>.w<width>.webp`. */
const THUMB_VARIANT = /^[0-9a-f]{12}\.w\d+\.webp$/;
/** A plate's image box is this wide, in CSS px, in the 640-px page layout
    (.media-plate__media, library.css); its height follows the image. */
const THUMB_SLOT_CSS_WIDTH = 166;

function thumbFileName(src) {
  const hash = createHash("sha1").update(src).digest("hex").slice(0, 12);
  let extension = ".jpg";
  try {
    const match = /\.[a-z0-9]+$/i.exec(new URL(src).pathname);
    if (match && THUMB_EXTENSIONS.has(match[0].toLowerCase())) {
      extension = match[0].toLowerCase();
    }
  } catch {
    /* keep default */
  }
  return `${hash}${extension}`;
}

/** Whether the bytes begin like a picture a browser shows. The name and the
    declared type are the server's word; an error page or an SVG, which can
    carry a script, must not be published from this site under either. */
function isPicture(bytes) {
  const at = (start, end) => bytes.toString("latin1", start, end);
  return (
    at(0, 3) === "\xff\xd8\xff" ||
    at(0, 8) === "\x89PNG\r\n\x1a\n" ||
    /^GIF8[79]a$/.test(at(0, 6)) ||
    (at(0, 4) === "RIFF" && at(8, 12) === "WEBP") ||
    /^ftypavi[fs]$/.test(at(4, 12))
  );
}

/** `previous` are the items as last published. A feed names a picture by its
    remote address every time, so one failed download would otherwise trade a
    file this site already has for that address, and prune the file. */
export async function mirrorThumbnails(items, dir = THUMBS_DIR_URL, previous = []) {
  const remote = items.filter((item) => /^https?:\/\//.test(item.image?.src ?? ""));
  if (remote.length === 0) return { mirrored: 0, kept: 0 };
  await mkdir(dir, { recursive: true });
  const published = new Map(
    previous
      .filter((item) => item?.image?.src?.startsWith?.(THUMBS_PUBLIC_PATH))
      .map((item) => [item.id, item.image]),
  );

  let mirrored = 0;
  let restored = 0;
  for (const item of remote) {
    const source = item.image.src;
    const fileName = thumbFileName(source);
    try {
      const response = await fetchWithTimeout(source);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length === 0) throw new Error("empty body");
      if (!isPicture(bytes)) throw new Error("not a picture");
      const target = new URL(fileName, dir);
      const existing = await readFile(target).catch(() => null);
      if (!existing?.equals(bytes)) {
        await writeFile(target, bytes);
        // The source changed under the same URL: its right-sized sibling was
        // made from the old picture and has to be made again.
        if (existing) await dropVariants(fileName, dir);
      }
      item.image.src = `${THUMBS_PUBLIC_PATH}${fileName}`;
      mirrored += 1;
    } catch (error) {
      const image = published.get(item.id);
      if (image) {
        // A copy: the steps after this one rewrite it in place.
        item.image = { ...image };
        restored += 1;
      }
      console.warn(
        `refresh-media: thumb mirror failed for ${source} ` +
          `(${error?.message ?? error}); ` +
          `keeping ${image ? "the picture published before" : "remote URL"}.`,
      );
    }
  }

  return { mirrored, kept: remote.length - mirrored - restored };
}

async function dropVariants(fileName, dir) {
  const hash = THUMB_HASH.exec(fileName)?.[0];
  if (!hash) return;
  for (const file of await readdir(dir)) {
    if (file.startsWith(`${hash}.`) && THUMB_VARIANT.test(file)) {
      await unlink(new URL(file, dir));
    }
  }
}

// --- right-sized thumbnails -------------------------------------------------
//
// Feeds hand over photos far larger than a plate: a 2040-px LinkedIn picture
// lands in a box 166 CSS px wide, and the book downloads every page's images
// soon after it opens. Each mirrored image wider than the plate's largest
// footprint gets a WebP sibling at that width, and the item points at it;
// everything else is left exactly as it is. scripts/lib/right-size.mjs holds
// the rules. Like the mirror, this never loses an item: whatever goes wrong
// for one image, it keeps the file it already had. repairThumbnails runs
// first, so every item starts on a file that exists.

/** The mirrored original a right-sized sibling was made from, if it is there. */
async function originalOf(variant, dir) {
  const hash = THUMB_HASH.exec(variant)?.[0];
  try {
    return (await readdir(dir)).find(
      (file) => file.startsWith(`${hash}.`) && !THUMB_VARIANT.test(file),
    );
  } catch {
    return undefined;
  }
}

/** Whether a mirrored file is there. Only "no such file" counts as missing:
    any other failure throws, so a passing I/O error cannot cost a picture. */
async function thumbExists(fileName, dir) {
  try {
    await stat(new URL(fileName, dir));
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

/**
 * Leaves every item on a file that exists, so a snapshot can never be
 * published pointing at nothing — a broken picture on the page, and a deploy
 * that fails its own checks until someone repairs the branch by hand.
 *
 * A right-sized sibling that has gone missing (dropped because its source
 * changed, or lost) falls back to the original beside it; rightSizeThumbnails
 * then makes the sibling again. A file with nothing left to fall back to
 * costs the item its picture and nothing else: the item stays, and a feed
 * that hands the picture over again mirrors it afresh.
 */
export async function repairThumbnails(items, dir = THUMBS_DIR_URL) {
  let restored = 0;
  let dropped = 0;
  for (const item of items) {
    const src = item.image?.src ?? "";
    if (!src.startsWith(THUMBS_PUBLIC_PATH)) continue;
    const fileName = src.slice(THUMBS_PUBLIC_PATH.length);
    try {
      if (await thumbExists(fileName, dir)) continue;
      const original = THUMB_VARIANT.test(fileName)
        ? await originalOf(fileName, dir)
        : undefined;
      if (original) {
        item.image.src = `${THUMBS_PUBLIC_PATH}${original}`;
        restored += 1;
        continue;
      }
      console.warn(
        `refresh-media: ${fileName} is missing and there is nothing to make ` +
          `it from; "${item.title ?? item.id}" goes without its picture ` +
          "until its feed hands it over again.",
      );
      delete item.image;
      dropped += 1;
    } catch (error) {
      console.warn(
        `refresh-media: could not check ${fileName} ` +
          `(${error?.message ?? error}); leaving it as it is.`,
      );
    }
  }
  return { restored, dropped };
}

export async function rightSizeThumbnails(items, dir = THUMBS_DIR_URL) {
  const local = items.filter((item) =>
    (item.image?.src ?? "").startsWith(THUMBS_PUBLIC_PATH),
  );
  if (local.length === 0) return { sized: 0, written: 0 };

  let lib;
  try {
    lib = await import("./right-size.mjs");
  } catch (error) {
    console.warn(
      `refresh-media: right-sizing unavailable (${error?.message ?? error}); ` +
        "thumbnails keep their mirrored files.",
    );
    return { sized: 0, written: 0 };
  }
  const box = { width: lib.footprintPixels(THUMB_SLOT_CSS_WIDTH) };

  let sized = 0;
  let written = 0;
  for (const item of local) {
    const fileName = item.image.src.slice(THUMBS_PUBLIC_PATH.length);
    if (THUMB_VARIANT.test(fileName)) {
      // Already right-sized, and repairThumbnails has seen the file is there.
      sized += 1;
      continue;
    }
    try {
      const result = await lib.rightSize({ dir, fileName, box });
      if (!result.fileName) continue;
      item.image.src = `${THUMBS_PUBLIC_PATH}${result.fileName}`;
      sized += 1;
      if (result.written) written += 1;
    } catch (error) {
      console.warn(
        `refresh-media: right-size failed for ${fileName} ` +
          `(${error?.message ?? error}); keeping the mirrored file.`,
      );
    }
  }
  return { sized, written };
}

/**
 * Deletes mirrored files the new snapshot has no use for. A file stays when
 * an item points at it, or when it is the original a pointed-at sibling was
 * made from — so an original outlives the right-sized file that replaced it
 * on the page, while a sibling nothing points at any more (an old width) goes.
 * This reads the final srcs rather than just this run's downloads, because
 * an item carried forward from the previous snapshot already holds a local
 * path and must keep the files behind it.
 */
export async function pruneThumbnails(items, dir = THUMBS_DIR_URL) {
  const used = new Set(
    items
      .map((item) => item.image?.src ?? "")
      .filter((src) => src.startsWith(THUMBS_PUBLIC_PATH))
      .map((src) => src.slice(THUMBS_PUBLIC_PATH.length)),
  );
  const sources = new Set(
    [...used].map((file) => THUMB_HASH.exec(file)?.[0]).filter(Boolean),
  );
  const keep = (file) =>
    used.has(file) ||
    (!THUMB_VARIANT.test(file) && sources.has(THUMB_HASH.exec(file)?.[0]));
  try {
    for (const file of await readdir(dir)) {
      if (!keep(file)) await unlink(new URL(file, dir));
    }
  } catch {
    /* pruning is best-effort */
  }
}
