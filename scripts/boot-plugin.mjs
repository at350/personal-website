/* Presses the boot script (src/boot.ts) into index.html with the names of the
   files each view needs. The script is compiled from the same source the app
   imports, so its idea of who gets which view cannot drift; the file names
   come from the finished bundle, so they cannot go stale. */

import { inlineScript } from "./inline-script.mjs";

export const BOOT_START = "<!--boot:start-->";
export const BOOT_END = "<!--boot:end-->";

/** The boot script's code for a set of preloads. */
export const compileBoot = (preloads) =>
  inlineScript("boot.ts", { __PRELOADS__: JSON.stringify(preloads) });

const chunksOf = (bundle) => Object.values(bundle).filter((f) => f.type === "chunk");

function chunkFor(bundle, source) {
  const chunk = chunksOf(bundle).find((f) =>
    f.facadeModuleId?.replace(/\?.*$/, "").endsWith(`/${source}`),
  );
  if (!chunk) throw new Error(`boot: ${source} is no longer a chunk of its own`);
  return chunk;
}

/** A chunk and everything it imports statically, dependencies last. */
function withImports(bundle, chunk, seen = new Set()) {
  if (seen.has(chunk.fileName)) return seen;
  seen.add(chunk.fileName);
  for (const file of chunk.imports) {
    if (bundle[file]) withImports(bundle, bundle[file], seen);
  }
  return seen;
}

/**
 * The code each view should have in flight before the app runs, in the order
 * it is needed. A want is the path of a module that is a chunk of its own (its
 * static imports and stylesheets come along), or `{ later: path }` for one
 * that must not compete with the rest.
 */
export function viewPreloads(bundle, base, views) {
  const entry = chunksOf(bundle).find((f) => f.isEntry);
  const shared = withImports(bundle, entry);
  const url = (file) => `${base}${file}`;

  const filesFor = (source, taken) => {
    const chunks = [...withImports(bundle, chunkFor(bundle, source))].filter(
      (file) => !taken.has(file) && taken.add(file),
    );
    const css = chunks.flatMap((f) => [...(bundle[f].viteMetadata?.importedCss ?? [])]);
    return [
      ...chunks.map((file) => [url(file), "script"]),
      ...css.map((file) => [url(file), "style"]),
    ];
  };

  return Object.fromEntries(
    Object.entries(views).map(([view, wants]) => {
      const taken = new Set(shared);
      return [
        view,
        [
          // The entry and what it cannot run without lead the queue: all of
          // this is wanted, but nothing here is wanted sooner.
          ...[...shared].map((file) => [url(file), "script"]),
          ...wants.flatMap((want) =>
            want.later
              ? filesFor(want.later, taken).map((file) => [...file, 1])
              : filesFor(want, taken),
          ),
        ],
      ];
    }),
  );
}

/** @returns {import("vite").Plugin} */
export function bootScript(views) {
  let base = "/";
  return {
    name: "boot-script",
    apply: "build",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      async handler(html, { bundle }) {
        if (!bundle) return html;
        const start = html.indexOf(BOOT_START);
        const end = html.indexOf(BOOT_END);
        if (start < 0 || end < start) {
          throw new Error("index.html lost its boot markers");
        }
        const code = await compileBoot(viewPreloads(bundle, base, views));
        return (
          html.slice(0, start) +
          `${BOOT_START}<script>${code}</script>` +
          html.slice(end)
        );
      },
    },
  };
}
