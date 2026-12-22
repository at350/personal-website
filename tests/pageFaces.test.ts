import { describe, expect, it } from "vitest";
import {
  ALL_PAGE_KEYS,
  facesByDistance,
  igniteFaces,
  spreadFaces,
  turnFaces,
} from "@/book3d/pageFaces";
import { createBurnPagePlan } from "@/ignite/IgniteBook";
import { SPREADS } from "@/magazine/folio";

const LAST = SPREADS.length - 1;
const spreads = SPREADS.map((_, index) => index);

describe("the faces each moment of the book shows", () => {
  it("rests on both faces of a spread, or the one a cover has", () => {
    expect(spreadFaces(0)).toEqual(["0:recto"]);
    expect(spreadFaces(4)).toEqual(["4:verso", "4:recto"]);
    expect(spreadFaces(LAST)).toEqual([`${LAST}:verso`]);
  });

  it("turns one leaf with the faces of the two spreads it joins", () => {
    expect(turnFaces(0, 1)).toEqual(["0:recto", "1:verso", "1:recto"]);
    expect(turnFaces(5, 4)).toEqual(["4:verso", "4:recto", "5:verso", "5:recto"]);
  });

  it("adds the leaves a jump flies past, front and back", () => {
    // Four crossed sheets, all of them flown.
    expect(turnFaces(2, 6)).toEqual([
      "2:verso", "2:recto", "3:verso", "3:recto", "4:verso",
      "4:recto", "5:verso", "5:recto", "6:verso", "6:recto",
    ]);
    // Ten crossed sheets, of which the riffle flies 0, 2, 5, 7 and 9.
    expect(turnFaces(0, LAST)).toEqual([
      "0:recto", "1:verso", "2:recto", "3:verso", "5:recto",
      "6:verso", "7:recto", "8:verso", "9:recto", "10:verso",
    ]);
  });

  it("names only faces that exist, once each, for any turn in either direction", () => {
    for (const from of spreads) {
      for (const to of spreads) {
        const faces = turnFaces(from, to);
        expect(new Set(faces).size).toBe(faces.length);
        expect(ALL_PAGE_KEYS).toEqual(expect.arrayContaining(faces));
        expect(faces).toEqual(expect.arrayContaining([...spreadFaces(from), ...spreadFaces(to)]));
      }
    }
  });

  it("covers exactly the pages Ignite can burn down to", () => {
    for (const spread of spreads) {
      const { left, right } = createBurnPagePlan(spread);
      const burned = [...left, ...right].map((page) => page.textureKey);
      expect(new Set(igniteFaces(spread))).toEqual(new Set(burned));
    }
  });

  it("queues every face, the open spread first and pages ahead before pages behind", () => {
    const order = facesByDistance(3);
    expect(order.slice(0, 6)).toEqual([
      "3:verso", "3:recto", "4:verso", "4:recto", "2:verso", "2:recto",
    ]);
    for (const spread of spreads) {
      expect([...facesByDistance(spread)].sort()).toEqual([...ALL_PAGE_KEYS].sort());
    }
  });
});
