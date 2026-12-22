import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { withoutWholeNamespace } from "../scripts/r3f-catalogue-plugin.mjs";
import { THREE_CATALOGUE } from "@/book3d/threeCatalogue";

const SRC = resolve(__dirname, "../src");

/** BookScene and every local module it reaches: all of it renders under
    <Canvas>, so every lowercase JSX tag there names a three.js class. */
function sceneModules() {
  const seen = new Map<string, ts.SourceFile>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    const source = ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    seen.set(file, source);
    ts.forEachChild(source, (node) => {
      if (
        !(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) ||
        !node.moduleSpecifier ||
        !ts.isStringLiteral(node.moduleSpecifier)
      ) {
        return;
      }
      const id = node.moduleSpecifier.text;
      const base = id.startsWith("@/")
        ? resolve(SRC, id.slice(2))
        : id.startsWith(".")
          ? resolve(dirname(file), id)
          : null;
      if (!base) return;
      for (const candidate of [base, `${base}.tsx`, `${base}.ts`]) {
        if (!/\.tsx?$/.test(candidate) || !ts.sys.fileExists(candidate)) continue;
        // Page faces are DOM, reached only through the capture farm.
        if (candidate.endsWith("pageTextures.tsx")) return;
        visit(candidate);
        return;
      }
    });
  };
  visit(resolve(SRC, "book3d/BookScene.tsx"));
  return [...seen.values()];
}

function intrinsicElements(source: ts.SourceFile) {
  const names = new Set<string>();
  const walk = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const name = node.tagName.getText(source);
      if (/^[a-z]/.test(name)) names.add(name);
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  return names;
}

describe("three.js catalogue", { timeout: 30_000 }, () => {
  it("names exactly the elements the scene draws", () => {
    const drawn = new Set<string>();
    for (const source of sceneModules()) {
      for (const name of intrinsicElements(source)) {
        if (name === "primitive") continue;
        drawn.add(name[0]!.toUpperCase() + name.slice(1));
      }
    }
    expect([...drawn].sort()).toEqual(Object.keys(THREE_CATALOGUE).sort());
  });

  it("still finds the call it removes in the installed R3F", () => {
    const file = resolve(
      __dirname,
      "../node_modules/@react-three/fiber/dist/react-three-fiber.esm.js",
    );
    const code = readFileSync(file, "utf8");
    expect(withoutWholeNamespace(code)).not.toContain("extend(THREE)");
    expect(() => withoutWholeNamespace("")).toThrow(/Review/);
  });
});
