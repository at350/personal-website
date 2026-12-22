/* A browser that cannot show the book still gets the issue: the reader opens
   in its place. That goes for a browser without WebGL, crawlers among them,
   and for a visitor whose connection lost part of the book's code. */
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SPREADS } from "@/magazine/folio";

const r3f = vi.hoisted(() => ({ canvas: {}, given: [] as unknown[] }));

vi.mock("@react-three/fiber", async (original) => {
  const { useLayoutEffect } = await import("react");
  return {
    ...(await original<typeof import("@react-three/fiber")>()),
    Canvas: ({ gl }: { gl: (settings: object) => unknown }) => {
      // As R3F does, which asks on every commit until it has a renderer.
      useLayoutEffect(() => {
        r3f.given.push(gl({ canvas: r3f.canvas }), gl({ canvas: r3f.canvas }));
      });
      return null;
    },
  };
});
vi.mock("@/book3d/faceRaster", async (original) => ({
  ...(await original<object>()),
  rasterizeFace: async () => document.createElement("canvas"),
}));

beforeEach(() => {
  vi.resetModules();
  // jsdom draws nothing, so it stands for a browser without WebGL.
  r3f.canvas = document.createElement("canvas");
  r3f.given = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  Element.prototype.scrollIntoView = vi.fn();
  window.innerWidth = 1440;
  history.replaceState(null, "", "/projects");
});
afterEach(() => {
  cleanup();
  vi.doUnmock("@/routes/BookView");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  history.replaceState(null, "", "/");
});

const openTheIssue = async () => {
  const { default: App } = await import("@/App");
  const { container } = render(<App />);
  expect(container.querySelector(".entry-loader")).not.toBeNull();
  await vi.waitFor(() => expect(container.querySelector(".reader")).not.toBeNull(), 20_000);
  for (const { id } of SPREADS) expect(container.querySelector(`#spread-${id}`), id).not.toBeNull();
  expect(container.querySelector(".entry-loader, .bstage")).toBeNull();
  // Nothing here offers what cannot be had.
  expect(container.textContent).toContain("read as pages");
  expect(container.textContent).not.toContain("open as book");
};

describe("without the book", { timeout: 60_000 }, () => {
  it("the reader opens when there is no WebGL to draw it with", async () => {
    await openTheIssue();
    // One canvas, one answer, however often it was asked for.
    expect(r3f.given.length).toBeGreaterThan(0);
    expect(new Set(r3f.given).size).toBe(1);
  });

  it("the reader opens when part of the book's code never arrives", async () => {
    vi.doMock("@/routes/BookView", () => {
      throw new Error("Failed to fetch dynamically imported module");
    });
    await openTheIssue();
    expect(r3f.given).toEqual([]);
  });
});
