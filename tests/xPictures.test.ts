// @vitest-environment node
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* A post's picture comes with its text, but not every source AnyAPI answers
   from has to list it. The posts are asked for again on every refresh, so what
   the site already shows must not go with a poorer answer. */

type Post = {
  id: string;
  title: string;
  image?: { src: string; alt: string; width?: number; height?: number };
};
const load = (file: string) =>
  import(/* @vite-ignore */ pathToFileURL(resolve(process.cwd(), "scripts/lib", file)).href);
const { fromAnyApiX, xPostsWithMediaListed } = (await load("feeds.mjs")) as {
  fromAnyApiX: (json: unknown, handle?: string) => Post[];
  xPostsWithMediaListed: (json: unknown) => Set<string>;
};
const { keepXPictures } = (await load("x-pictures.mjs")) as {
  keepXPictures: (items: Post[], listed: Set<string>, previous?: Post[]) => number;
};

const HELD = "/media/thumbs/0123456789ab.w640.webp";
const NEW = "https://pbs.twimg.com/media/new.jpg";
const photo = { type: "photo", url: NEW, width: 1200, height: 800 };

/** The answer to a refresh: each post's media, or nothing where it is left out. */
const answer = (...media: unknown[]) => ({
  output: {
    found: true,
    data: {
      nextCursor: null,
      tweets: media.map((list, index) => ({
        id: String(index + 1),
        text: `Post ${index + 1} https://t.co/abc123`,
        url: `https://x.com/alan_tai1/status/${index + 1}`,
        createdUtc: 1787071196,
        ...(list !== undefined && { media: list }),
      })),
    },
  },
});
const held = (id: number): Post => ({
  id: `x:${id}`,
  title: `Post ${id}`,
  image: { src: HELD, alt: "" },
});

function refresh(json: unknown, previous: Post[] = []) {
  const posts = fromAnyApiX(json);
  const kept = keepXPictures(posts, xPostsWithMediaListed(json), previous);
  return { kept, srcs: posts.map(({ image }) => image?.src) };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("the pictures of X posts", () => {
  it("come from the answer that brings the posts", () => {
    expect(fromAnyApiX(answer([photo, { ...photo, url: `${NEW}?2` }]))[0]?.image).toEqual({
      src: NEW,
      alt: "Image from the post “Post 1”",
      width: 1200,
      height: 800,
    });
  });

  it("are the still, not the film, of a video", () => {
    const video = { type: "video", url: NEW, videoUrl: "https://video.twimg.com/a.mp4" };
    expect(refresh(answer([video])).srcs).toEqual([NEW]);
  });

  it("never come from a post that is only quoted", () => {
    const json = answer([]);
    Object.assign(json.output.data.tweets[0]!, { quotedPost: { id: "9", media: [photo] } });
    expect(refresh(json).srcs).toEqual([undefined]);
  });

  it("stay on the posts whose media the answer leaves out", () => {
    const json = answer([photo], undefined, undefined);
    expect(refresh(json, [held(2)])).toEqual({ kept: 1, srcs: [NEW, HELD, undefined] });
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("give way to what the answer lists: another picture, or none", () => {
    expect(refresh(answer([photo], []), [held(1), held(2)])).toEqual({
      kept: 0,
      srcs: [NEW, undefined],
    });
  });

  it("say so in the log when no post's media is listed", () => {
    expect(refresh(answer(undefined, undefined), [held(1)])).toEqual({
      kept: 1,
      srcs: [HELD, undefined],
    });
    expect(vi.mocked(console.warn).mock.calls.flat().join()).toContain("lists no media");
  });
});
