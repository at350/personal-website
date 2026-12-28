// Plain text out of the light HTML that feeds carry.

import { decodeHTMLStrict } from "entities";

/** Strict: only what ends in a semicolon. "?a=1&copy=2" in a post is an address,
    not a copyright sign. */
export const decodeEntities = (text) => decodeHTMLStrict(text);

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
