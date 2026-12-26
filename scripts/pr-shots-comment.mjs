/* Prints the comment for a folder of pictures from scripts/pr-shots.mjs.

     node scripts/pr-shots-comment.mjs <folder> <address the pictures are at>

   It needs nothing installed: the job that may write to the repository runs
   this and no package. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** How the workflow finds the comment again, to write over it. */
export const MARK = "<!-- pr-shots -->";
/** Past this the rest wait behind a fold. */
const IN_SIGHT = 6;

const cell = (address, file, words) => (file ? `<img src="${address}/${file}" alt="${words}">` : "None");

export function commentFor({ pages, changed }, address) {
  if (changed.length === 0) {
    return `${MARK}\nAll ${pages} pages look the same as before, on a phone and on a desktop.\n`;
  }
  const tables = changed.map(
    ({ name, before, after }) =>
      `**${name}**\n\n| Before | After |\n| --- | --- |\n` +
      `| ${cell(address, before, `${name}, before`)} | ${cell(address, after, `${name}, after`)} |\n`,
  );
  const rest = tables.slice(IN_SIGHT);
  return [
    MARK,
    `This changes how ${changed.length} ${changed.length === 1 ? "page looks" : "pages look"}. ` +
      `The 3D book is not in the pictures.\n`,
    ...tables.slice(0, IN_SIGHT),
    ...(rest.length ? [`<details><summary>${rest.length} more</summary>\n`, ...rest, "</details>\n"] : []),
  ].join("\n");
}

const [folder, address] = process.argv.slice(2);
if (folder && address && process.argv[1]?.endsWith("pr-shots-comment.mjs")) {
  process.stdout.write(commentFor(JSON.parse(readFileSync(join(folder, "changed.json"), "utf8")), address));
}
