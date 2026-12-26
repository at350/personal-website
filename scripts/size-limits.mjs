/* Holds the build to a size, as a visitor downloads it. A limit is a little
   above what the site weighs today: a new dependency or a picture straight out
   of a camera trips it, a normal change does not. When something is worth its
   weight, raise the limit in the same pull request.

     npm run build && npm run test:size

   The library's thumbnails come from the feeds and are left out. */
import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { gzipSync } from "node:zlib";

const KB = 1024;
const files = (await readdir("dist", { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => `${entry.parentPath}/${entry.name}`.replace(/^dist\//, ""));

const raw = (file) => readFileSync(`dist/${file}`);
const zipped = (file) => gzipSync(raw(file)).length;
const sum = (list) => list.reduce((total, size) => total + size, 0);
const largest = (list, size) =>
  list.map((file) => ({ file, size: size(file) })).sort((a, b) => b.size - a.size)[0];

const home = raw("index.html").toString();
const first = [...home.matchAll(/<(?:script|link)\b[^>]*\s(?:src|href)="\/(assets\/[^"]+\.(?:js|css))"/g)]
  .map(([, file]) => file);
const pages = files.filter((file) => file.endsWith(".html"));
const pictures = files.filter((file) => /\.(?:jpe?g|png|webp|avif|gif|svg)$/.test(file) && !file.startsWith("media/"));

const page = largest(pages, zipped);
const picture = largest(pictures, (file) => raw(file).length);
const limits = [
  { what: "scripts and styles that every page loads", size: sum(first.map(zipped)), limit: 155 },
  { what: "all scripts", size: sum(files.filter((f) => f.endsWith(".js")).map(zipped)), limit: 550 },
  { what: "all styles", size: sum(files.filter((f) => f.endsWith(".css")).map(zipped)), limit: 18 },
  { what: `largest page (${page.file})`, size: page.size, limit: 36 },
  { what: `largest picture (${picture.file})`, size: picture.size, limit: 280 },
];

// A build that moved its files would otherwise weigh nothing, and pass.
if (first.length < 2) throw new Error("dist/index.html names no script or no style");

for (const { what, size, limit } of limits) {
  const over = size > limit * KB;
  console.log(`${over ? "✗" : "✓"} ${what}: ${Math.round(size / KB)} of ${limit} KB`);
  if (over) process.exitCode = 1;
}
