/* Scripts the page runs before the app has arrived, compiled from the app's
   own source so the rules they follow are the app's and cannot drift. The
   press prints them into the HTML: src/boot.ts through boot-plugin.mjs, and
   src/single/firstPage.inline.ts through prerender.mjs. */

import { fileURLToPath } from "node:url";
import { build } from "vite";

const src = (path) => fileURLToPath(new URL(`../src/${path}`, import.meta.url));

/** src/<entry> and everything it imports, minified, ready for a <script>. */
export async function inlineScript(entry, define = {}) {
  /** @type {any[]} */
  const [{ output }] = [
    await build({
      configFile: false,
      logLevel: "silent",
      publicDir: false,
      resolve: { alias: { "@": src("") } },
      define,
      build: {
        write: false,
        target: "es2018",
        lib: { entry: src(entry), name: "page", formats: ["iife"] },
      },
    }),
  ].flat();
  const code = output[0].code.trim();
  if (/<\/script/i.test(code)) {
    throw new Error(`${entry} would close its own <script> tag`);
  }
  return code;
}
