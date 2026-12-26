import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import * as normalize from "@/lib/media/normalize";
import { MediaItemSchema } from "@/lib/media/types";

/* What a feed could send if its site broke, changed or was taken over. The
   update job runs with nobody watching, and what it writes goes live. */

type Read = (body: string) => Record<string, unknown>[];
let job: Record<"fromLetterboxdRss" | "fromGoodreadsRss", Read> & {
  fromAnyApiX: (body: unknown) => Record<string, unknown>[];
  fromAnyApiLinkedIn: (body: unknown) => Record<string, unknown>[];
};

beforeAll(async () => {
  job = await import(
    /* @vite-ignore */ pathToFileURL(resolve(process.cwd(), "scripts/refresh-media.mjs")).href
  );
});

const feed = (items: string, before = "") => `${before}<rss><channel>${items}</channel></rss>`;
const film = ({ title = "Ran", link = "https://letterboxd.com/a/film/ran/", more = "" } = {}) =>
  `<item><title>${title}</title><link>${link}</link><guid>g</guid>${more}</item>`;
const GOOD = film().replace("<guid>g<", "<guid>good<");

/** Each breaks one limit that the app holds an item to. */
const REFUSED: Record<string, string> = {
  "a link that runs a script": film({ link: "javascript:alert(1)" }),
  "a link to nowhere": film({ link: "//evil.example/x" }),
  "a picture off the disk": film({
    more: "<description>&lt;img src=&quot;file:///etc/passwd&quot;&gt;</description>",
  }),
  "a title as long as a book": film({ title: "A".repeat(300) }),
  "a rating of 99": film({ more: "<letterboxd:memberRating>99</letterboxd:memberRating>" }),
  "a year far from now": film({ more: "<letterboxd:filmYear>90000</letterboxd:filmYear>" }),
};

describe("a feed that sends something the app will not take", () => {
  it.each(Object.entries(REFUSED))("drops %s and keeps the rest", (_, bad) => {
    for (const read of [job.fromLetterboxdRss, normalize.fromLetterboxdRss as unknown as Read]) {
      expect(read(feed(bad + GOOD)).map((item) => item.id)).toEqual(["letterboxd:good"]);
    }
  });

  it("counts a feed of nothing else as empty, so the films published before stay", () => {
    expect(job.fromLetterboxdRss(feed(Object.values(REFUSED).join("")))).toEqual([]);
  });

  it("drops a post with a script for a link or an impossible picture", () => {
    const post = { id: "1", text: "hello", url: "https://www.linkedin.com/posts/1" };
    const read = (items: unknown[]) => job.fromAnyApiLinkedIn({ data: { items } });
    expect(read([post])).toHaveLength(1);
    expect(read([{ ...post, url: "javascript:alert(1)" }])).toEqual([]);
    expect(read([{ ...post, images: [{ url: "data:text/html,x" }] }])).toEqual([]);
    expect(
      read([{ ...post, images: [{ url: "https://e.example/a.jpg", width: 90_000, height: 1 }] }]),
    ).toEqual([]);
  });

  it("keeps only items the app takes, from the real feeds too", () => {
    const real = (name: string) => readFileSync(join(process.cwd(), "tests/fixtures", name), "utf8");
    const kept = [
      ...job.fromLetterboxdRss(real("letterboxd.rss.xml")),
      ...job.fromGoodreadsRss(real("goodreads.rss.xml")),
    ];
    expect(kept.length).toBeGreaterThan(0);
    for (const item of kept) expect(() => MediaItemSchema.parse(item)).not.toThrow();
  });
});

describe("a feed that attacks the reader", () => {
  it("does not open a file that the feed names", () => {
    const body = feed(film({ title: "&x;" }), '<!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>');
    expect(() => job.fromLetterboxdRss(body)).toThrow(/external entities/i);
  });

  it("does not unfold an entity that multiplies", () => {
    const line = (name: string, of: string) => `<!ENTITY ${name} "${`&${of};`.repeat(10)}">`;
    const bomb = `<!DOCTYPE r [<!ENTITY a "aaaaaaaaaa">${line("b", "a")}${line("c", "b")}${line("d", "c")}${line("e", "d")}]>`;
    let size = 0;
    try {
      size = JSON.stringify(job.fromLetterboxdRss(feed(film({ title: "&e;" }), bomb))).length;
    } catch {
      // Refused is as good as ignored.
    }
    expect(size).toBeLessThan(1_000);
  });

  it("does not let a tag reach the objects of the job", () => {
    const body = feed(film({ more: "<__proto__><taken>1</taken></__proto__>" }));
    try {
      job.fromLetterboxdRss(body);
    } catch {
      // Refused is fine.
    }
    expect(({} as Record<string, unknown>).taken).toBeUndefined();
  });

  it("reads text made to stall a pattern in a moment", () => {
    const describe = (text: string) => film({ more: `<description>${text}</description>` });
    const bodies = [
      describe("&lt;img ".repeat(50_000)),
      describe("&lt;".repeat(200_000)),
      film({ title: `A, 2000 - ${" ".repeat(50_000)}x` }),
    ];
    const start = performance.now();
    for (const body of bodies) job.fromLetterboxdRss(feed(body));
    job.fromAnyApiX({ data: { tweets: [{ id: "1", text: `${" https://t.co/a".repeat(20_000)} x` }] } });
    // These took over a minute before the patterns had limits.
    expect(performance.now() - start).toBeLessThan(3_000);
  });
});
