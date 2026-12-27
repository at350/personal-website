import { describe, expect, it } from "vitest";
import { items } from "virtual:media-library";
import { loadMedia } from "@/lib/media/store";
import { plainAddresses, plainLetters, printedMedia, WALL_CAPACITY } from "@/lib/media/printed";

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

  it("sets a headline typed in look-alike bold letters in our own type", () => {
    const [post] = loadMedia().filter((item) => item.kind === "post");
    const title = "My team took home the 𝟭𝘀𝘁 𝗣𝗹𝗮𝗰𝗲…";
    expect(printedMedia([{ ...post!, title }])[0]?.title).toBe("My team took home the 1st Place…");
    expect(plainLetters("𝑤ℎ𝑦 and ℎ𝑜𝑤, 𝒮ℯ𝓇𝒾ℴ𝓊𝓈")).toBe("why and how, Serious");
  });

  it("leaves every other sign as it was written", () => {
    for (const title of ["we reached 2⁸ followers", "Peel™ at ½ price 🍊", "ℝ, ℏ and №5", "天地 é ﬁ"]) {
      expect(plainLetters(title)).toBe(title);
    }
  });

  it("prints a link that is a whole post short enough for its plate", () => {
    const [post] = loadMedia().filter((item) => item.kind === "post");
    const [plate] = printedMedia([{ ...post!, title: "https://northwesterngame.com/" }]);
    expect(plate?.title.replaceAll("\u200b", "")).toBe("northwesterngame.com");
    expect(plate?.url).toBe(post!.url);
  });

  it("lets a long address turn its line, and leaves the words around it", () => {
    expect(plainAddresses("read https://www.example.com/one/two-three?id=4 today").split("\u200b")).toEqual([
      "read example", ".com/", "one/", "two", "-three", "?id", "=4 today",
    ]);
    for (const title of ["https://", "either/or, 1/ we won", "a.b c-d"]) {
      expect(plainAddresses(title)).toBe(title);
    }
  });
});
