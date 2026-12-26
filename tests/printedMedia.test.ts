import { describe, expect, it } from "vitest";
import { items } from "virtual:media-library";
import { loadMedia } from "@/lib/media/store";
import { printedMedia, WALL_CAPACITY } from "@/lib/media/printed";

const filters = ["all", "post", "film", "book", "article", "video", "photo", "link"];

describe("the pressed media library", () => {
  it("is the validated store's list, trimmed to what the wall prints", () => {
    expect(items).toEqual(JSON.parse(JSON.stringify(printedMedia(loadMedia()))));
  });

  it("leaves out the excerpts, which the wall does not show", () => {
    expect(loadMedia().some((item) => item.excerpt)).toBe(true);
    expect(items.filter((item) => item.excerpt)).toEqual([]);
  });

  it("seats the same plates in the same order under every filter", () => {
    const seated = (list: readonly { id: string; kind: string }[], filter: string) =>
      list
        .filter((item) => filter === "all" || item.kind === filter)
        .slice(0, WALL_CAPACITY)
        .map((item) => item.id);
    for (const filter of filters) {
      expect(seated(items, filter), filter).toEqual(seated(loadMedia(), filter));
    }
  });
});
