// @vitest-environment node
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* X's posts come from one place and their pictures from another, which stops
   answering now and then. The posts are asked for again on every refresh, so
   what the site already shows must not go with it. */

type Post = { id: string; title: string; image?: { src: string; alt: string } };
const { attachXMedia } = (await import(
  /* @vite-ignore */ pathToFileURL(resolve(process.cwd(), "scripts/lib/x-pictures.mjs")).href
)) as {
  attachXMedia: (
    items: Post[],
    previous?: Post[],
  ) => Promise<{ found: number; kept: number; gaveUp: boolean }>;
};

const post = (id: number, src?: string): Post => ({
  id: `x:${id}`,
  title: `Post ${id}`,
  ...(src && { image: { src, alt: "" } }),
});
const HELD = "/media/thumbs/0123456789ab.w640.webp";
const NEW = "https://pbs.twimg.com/media/new.jpg";
const photo = { mediaDetails: [{ media_url_https: NEW }] };

/** X's answer to each post: a body, or nothing for a failure. */
let answers: Record<string, unknown>;
const lookup = vi.fn(async (input: string) => {
  const body = answers[new URL(input).searchParams.get("id")!];
  return body ? Response.json(body) : new Response("", { status: 403 });
});

beforeEach(() => {
  answers = {};
  lookup.mockClear();
  vi.stubGlobal("fetch", lookup);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const srcs = (posts: Post[]) => posts.map(({ image }) => image?.src);

describe("the pictures of X posts", () => {
  it("stay when X does not answer, on the posts it was not asked about too", async () => {
    const posts = [1, 2, 3, 4, 5].map((id) => post(id));
    const result = await attachXMedia(posts, [post(1, HELD), post(2), post(5, HELD)]);
    expect(srcs(posts)).toEqual([HELD, undefined, undefined, undefined, HELD]);
    expect(result).toEqual({ found: 0, kept: 2, gaveUp: true });
    expect(lookup).toHaveBeenCalledTimes(3);
  });

  it("give way to what X answers: another picture, or none", async () => {
    answers = { 1: photo, 2: { text: "no picture" } };
    const posts = [post(1), post(2)];
    const result = await attachXMedia(posts, [post(1, HELD), post(2, HELD)]);
    expect(srcs(posts)).toEqual([NEW, undefined]);
    expect(result).toEqual({ found: 1, kept: 0, gaveUp: false });
  });

  it("do not count as stopped for one post that X will not show", async () => {
    answers = { 1: photo, 3: photo };
    const posts = [post(1), post(2), post(3)];
    expect(await attachXMedia(posts)).toEqual({ found: 2, kept: 0, gaveUp: false });
    expect(srcs(posts)).toEqual([NEW, undefined, NEW]);
  });

  it("say why in the log when they stop", async () => {
    await attachXMedia([1, 2, 3].map((id) => post(id)));
    expect(vi.mocked(console.warn).mock.calls.flat().join()).toContain("HTTP 403");
  });
});
