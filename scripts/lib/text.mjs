// Plain text out of the light HTML that feeds carry.

export function decodeEntities(text) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&(?:nbsp|#160);/g, " ")
    .replace(/&(?:mdash|#8212);/g, "—")
    // Last, or "&amp;lt;" would be decoded twice and lose what was written.
    .replace(/&amp;/g, "&");
}

export function stripHtml(html) {
  return decodeEntities(html.replace(/<[^<>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/** Ends before a letter it would cut in two: an emoji is two units long. */
export const truncate = (text, max) =>
  text.length <= max
    ? text
    : `${text.slice(0, max - 1).replace(/[\ud800-\udbff]$/, "").trimEnd()}…`;
