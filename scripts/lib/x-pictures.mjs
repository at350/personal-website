// Keeps the pictures of X posts through an answer that leaves them out.

/**
 * A post's picture comes with its text, in the answer of twitter.user_posts.
 * AnyAPI answers from more than one source, though, and one of them may leave
 * the media out. The posts are asked for again on every refresh, so such an
 * answer would take down pictures the site already holds. A post whose media
 * the answer does list (`listed`) has the picture named there, or none; any
 * other gets back the one it was published with. Returns how many did.
 */
export function keepXPictures(items, listed, previous = []) {
  if (items.length > 0 && listed.size === 0) {
    console.warn(
      "refresh-media: x: the answer lists no media for any post; " +
        "posts keep the pictures they had",
    );
  }
  const published = new Map(previous.map((item) => [item?.id, item?.image]));
  let kept = 0;
  for (const item of items) {
    const image = listed.has(item.id) ? undefined : published.get(item.id);
    if (!image) continue;
    item.image = image;
    kept += 1;
  }
  return kept;
}
