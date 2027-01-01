/* Presses the media library at build time. src/lib/media/store.ts still
   validates every feed item and merges it with the seed exactly as before; it
   just runs here, once, so the page ships the finished list instead of the
   raw snapshot, the schemas, and a validator. */

import { fileURLToPath } from "node:url";
import { runnerImport } from "vite";

const ID = "virtual:media-library";
const src = (path) => fileURLToPath(new URL(`../src/lib/media/${path}`, import.meta.url));

/** @returns {import("vite").Plugin} */
export function mediaLibrary() {
  return {
    name: "media-library",
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    async load(id) {
      if (id !== `\0${ID}`) return null;
      for (const file of ["live.json", "videos.json", "seed.ts", "store.ts", "types.ts", "printed.ts"]) {
        this.addWatchFile(src(file));
      }
      const load = async (file) =>
        (await runnerImport(src(file), { configFile: false, logLevel: "error" })).module;
      const { loadMedia } = await load("store.ts");
      const { printedMedia } = await load("printed.ts");
      const json = JSON.stringify(printedMedia(loadMedia()));
      return `export const items = JSON.parse(${JSON.stringify(json)});`;
    },
  };
}
