/* R3F's <Canvas> runs `extend(THREE)`: every class three exports becomes
   reachable, so no bundler may drop any of them. The book names the ten
   elements it draws in src/book3d/threeCatalogue.ts instead, and this plugin
   removes the one call that keeps the rest. It throws when the line is not
   there, so a bump of @react-three/fiber is reviewed, not silently undone. */

const CANVAS = /@react-three\/fiber\/dist\/react-three-fiber\.esm\.js(\?|$)/;
const REGISTER_ALL = "  React.useMemo(() => extend(THREE), []);\n";

export function withoutWholeNamespace(code) {
  if (code.split(REGISTER_ALL).length !== 2) {
    throw new Error(
      "Review scripts/r3f-catalogue-plugin.mjs: R3F's Canvas no longer registers THREE the way it expects.",
    );
  }
  return code.replace(REGISTER_ALL, "\n");
}

/** @returns {import("vite").Plugin} */
export function r3fCatalogue() {
  let transformed = false;
  return {
    name: "r3f-catalogue",
    apply: "build",
    transform(code, id) {
      if (!CANVAS.test(id)) return null;
      transformed = true;
      return { code: withoutWholeNamespace(code), map: null };
    },
    buildEnd(error) {
      if (!error && !transformed && !this.environment?.config?.build?.ssr) {
        this.error("r3f-catalogue never saw @react-three/fiber's Canvas.");
      }
    },
  };
}
