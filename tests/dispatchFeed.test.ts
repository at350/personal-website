import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { describe, expect, it } from "vitest";
import { dispatches } from "@/lib/content";
import type { Dispatch } from "@/lib/content-types";
import { FEED, SITE_URL } from "@/lib/route-meta";

/* Read the feed as a feed reader does: XML first, then the HTML it carried. */
async function articlesIn(notes: readonly Dispatch[]) {
  const { feedFor } = (await import(
    /* @vite-ignore */
    pathToFileURL(join(process.cwd(), "scripts", "prerender.mjs")).href
  )) as {
    feedFor: (site: string, feed: typeof FEED, dispatches: readonly Dispatch[]) => string;
  };
  const xml = feedFor(SITE_URL, FEED, notes);
  expect(XMLValidator.validate(xml)).toBe(true);
  expect(xml).toContain('xmlns:content="http://purl.org/rss/1.0/modules/content/"');

  const parsed = new XMLParser({ isArray: (name) => name === "item" }).parse(xml) as {
    rss: { channel: { item: { "content:encoded": string }[] } };
  };
  return parsed.rss.channel.item.map((item) => {
    const { body } = new DOMParser().parseFromString(item["content:encoded"], "text/html");
    return body;
  });
}

const paragraphs = (article: HTMLElement) =>
  [...article.querySelectorAll("p")].map((p) => p.textContent);

describe("the text of a note in the feed", () => {
  it("carries every note whole, under its dek", async () => {
    const articles = await articlesIn(dispatches);
    expect(articles.map(paragraphs)).toEqual(dispatches.map((d) => [d.dek, ...d.body]));
  });

  it("keeps copy that looks like markup as the words it is", async () => {
    const body = ["<script>alert(1)</script> & <b>bold</b>", "a ]]> b", "&amp; $& $1"];
    const [article] = await articlesIn([{ ...dispatches[0]!, dek: "1 < 2", body }]);
    expect(paragraphs(article!)).toEqual(["1 < 2", ...body]);
    expect(article!.querySelector("script, b")).toBeNull();
  });
});
