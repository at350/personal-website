import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface Package {
  resolved?: string;
  integrity?: string;
  hasInstallScript?: boolean;
}

const { packages } = JSON.parse(readFileSync("package-lock.json", "utf8")) as {
  packages: Record<string, Package>;
};
const installed = Object.entries(packages).filter(([path]) => path !== "");

/* It ships its Mac program ready-made, and the script would only build that
   again. Nothing else in the tree has one. */
const WORKS_WITHOUT_ITS_SCRIPT = ["node_modules/fsevents"];

describe("the packages npm installs", () => {
  it("run no code while they install", () => {
    expect(readFileSync(".npmrc", "utf8")).toMatch(/^ignore-scripts=true$/m);
  });

  it("do not need to", () => {
    const scripted = installed.filter(([, entry]) => entry.hasInstallScript).map(([path]) => path);
    expect(scripted.filter((path) => !WORKS_WITHOUT_ITS_SCRIPT.includes(path))).toEqual([]);
  });

  it("all come from npm's registry, held to a checksum", () => {
    const strays = installed
      .filter(
        ([, { resolved, integrity }]) =>
          !resolved?.startsWith("https://registry.npmjs.org/") || !integrity?.startsWith("sha512-"),
      )
      .map(([path]) => path);
    expect(strays).toEqual([]);
  });
});

describe("the Node version", () => {
  it("is written down once, and every workflow reads it there", () => {
    expect(readFileSync(".nvmrc", "utf8")).toMatch(/^\d+\n$/);
    const versions = readdirSync(".github/workflows").flatMap((file) =>
      [...readFileSync(`.github/workflows/${file}`, "utf8").matchAll(/node-version.*/g)].map(
        ([line]) => `${file} ${line}`,
      ),
    );
    expect(versions.length).toBeGreaterThan(0);
    expect(versions.filter((line) => !/node-version-file: (after\/)?\.nvmrc$/.test(line))).toEqual([]);
  });
});
