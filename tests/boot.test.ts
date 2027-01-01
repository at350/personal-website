// @vitest-environment node
import { createContext, runInContext } from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";
import { compileBoot, viewPreloads, type Preload } from "../scripts/boot-plugin.mjs";
import {
  HOVER_NONE,
  POINTER_COARSE,
  REDUCED_MOTION,
  isTouchPrimary,
  resolveViewMode,
  type ViewMode,
} from "@/magazine/viewMode";

const PRELOADS: Record<string, Preload[]> = {
  book: [
    ["/assets/index-1.js", "script"],
    ["/assets/BookView-1.js", "script"],
    ["/assets/BookView-1.css", "style"],
    ["/assets/StageCanvas-1.js", "script", 1],
  ],
  single: [["/assets/SinglePage-1.js", "script"]],
};

interface Visitor {
  stored: string | null | Error;
  reduced: boolean;
  hoverNone: boolean;
  coarse: boolean;
  width: number;
}

/** A page's <head> as the script finds it: nothing but the globals it uses. */
function visit(code: string, visitor: Visitor) {
  const links: Record<string, string>[] = [];
  const classes = new Set<string>();
  const documentElement = { classList: { add: (c: string) => classes.add(c) }, dataset: {} as Record<string, string> };
  const window = {
    addEventListener: () => {},
    innerWidth: visitor.width,
    matchMedia: (query: string) => ({
      matches:
        { [REDUCED_MOTION]: visitor.reduced, [HOVER_NONE]: visitor.hoverNone, [POINTER_COARSE]: visitor.coarse }[query] ??
        (() => { throw new Error(`unexpected query ${query}`); })(),
    }),
  };
  runInContext(code, createContext({
    window,
    localStorage: {
      getItem(key: string) {
        if (visitor.stored instanceof Error) throw visitor.stored;
        return key === "fn-view" ? visitor.stored : null;
      },
    },
    document: {
      documentElement,
      createElement: () => {
        const link: Record<string, string> = {};
        Object.defineProperty(link, "setAttribute", { value: (k: string, v: string) => { link[k] = v; } });
        return link;
      },
      head: { append: (link: Record<string, string>) => links.push({ ...link }) },
    },
  }));
  return { view: documentElement.dataset.view, js: classes.has("js"), links };
}

const VISITORS: Visitor[] = [];
for (const stored of [null, "book", "single", "reader", "nonsense", new Error("SecurityError")])
  for (const reduced of [false, true])
    for (const hoverNone of [false, true])
      for (const coarse of [false, true])
        for (const width of [390, 699, 700, 899, 900, 1440])
          VISITORS.push({ stored, reduced, hoverNone, coarse, width });

describe("the boot script", { timeout: 30_000 }, () => {
  let code = "";
  beforeAll(async () => {
    code = await compileBoot(PRELOADS);
  });

  it("answers every visitor the way the app will", () => {
    expect(VISITORS).toHaveLength(288);
    for (const visitor of VISITORS) {
      const { stored, reduced, hoverNone, coarse, width } = visitor;
      const override = ["book", "single", "reader"].includes(stored as string) ? (stored as ViewMode) : null;
      const expected = resolveViewMode(override, reduced, width, isTouchPrimary(hoverNone, coarse));
      const { view, js, links } = visit(code, visitor);
      expect(view, JSON.stringify(visitor)).toBe(expected);
      expect(js).toBe(true);
      expect(links.map((link) => link.href)).toEqual((PRELOADS[expected] ?? []).map(([href]) => href));
    }
  });

  it("asks for each file the way the app will ask again", () => {
    const { links } = visit(code, { stored: null, reduced: false, hoverNone: false, coarse: false, width: 1440 });
    expect(links).toEqual([
      { rel: "modulepreload", as: "script", crossOrigin: "", href: "/assets/index-1.js" },
      { rel: "modulepreload", as: "script", crossOrigin: "", href: "/assets/BookView-1.js" },
      { rel: "preload", as: "style", crossOrigin: "", href: "/assets/BookView-1.css" },
      { rel: "modulepreload", as: "script", fetchpriority: "low", crossOrigin: "", href: "/assets/StageCanvas-1.js" },
    ]);
  });

  it("cannot close its own tag", () => {
    expect(code).not.toMatch(/<\/script/i);
    expect(code).not.toContain("\n");
  });
});

describe("the files a view needs", () => {
  const chunk = (fileName: string, facade: string, imports: string[] = [], css: string[] = [], isEntry = false) => ({
    type: "chunk", fileName, facadeModuleId: facade, imports, isEntry, viteMetadata: { importedCss: new Set(css) },
  });
  const bundle = Object.fromEntries(
    [
      chunk("assets/index.js", "/x/index.html", ["assets/react.js"], ["assets/index.css"], true),
      chunk("assets/react.js", ""),
      chunk("assets/engine.js", "/x/src/magazine/engine.ts"),
      chunk("assets/BookView.js", "/x/src/routes/BookView.tsx", ["assets/index.js", "assets/engine.js"], ["assets/BookView.css"]),
      chunk("assets/StageCanvas.js", "/x/src/book3d/StageCanvas.tsx", ["assets/index.js", "assets/BookView.js"]),
      chunk("assets/tables.js", "/x/node_modules/three/tables.js?v=1"),
      { type: "asset", fileName: "assets/index.css" },
    ].map((file) => [file.fileName, file]),
  ) as never;

  it("puts the entry first, then the wants in order, and honours the base path", () => {
    expect(
      viewPreloads(bundle, "/repo/", {
        book: ["src/routes/BookView.tsx", "src/book3d/StageCanvas.tsx", { later: "three/tables.js" }],
      }),
    ).toEqual({
      book: [
        ["/repo/assets/index.js", "script"],
        ["/repo/assets/react.js", "script"],
        ["/repo/assets/BookView.js", "script"],
        ["/repo/assets/engine.js", "script"],
        ["/repo/assets/BookView.css", "style"],
        ["/repo/assets/StageCanvas.js", "script"],
        ["/repo/assets/tables.js", "script", 1],
      ],
    });
  });

  it("stops the build when a view's module is no longer a chunk", () => {
    expect(() => viewPreloads(bundle, "/", { single: ["src/single/SinglePageView.tsx"] })).toThrow(
      /SinglePageView\.tsx is no longer a chunk/,
    );
  });
});
