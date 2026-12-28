/* The Content-Security-Policy each printed page carries. GitHub Pages cannot
   send headers, so it travels as a <meta>, which holds for everything the
   parser meets after it: the press puts it first in <head>.

   Scripts run from this site alone. The few printed inline are named by hash,
   taken from the finished document, so an edit to one never needs an edit
   here. Styles stay open to inline ones: React prints style attributes, and
   the book copies a page's styles into the picture it takes of it. */

import { createHash } from "node:crypto";
import { BEACON_SRC } from "./cf-beacon-plugin.mjs";

/** Where Cloudflare's beacon reports, when the build has one. */
const BEACON_REPORTS = "https://cloudflareinsights.com";

/** The names src/lib/ownMarkup.ts gives the site's own markup. */
const MARKUP = ["first-page", "printed-copy"];

const CHARSET = /<meta charset="[^"]*"\s*\/?>/i;
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script[^>]*>/gi;

/** The code of every inline script the browser would run. A script with a
    type of its own (JSON-LD, the phone's first page) is data, which no policy
    stops. */
const inlineCode = (html) =>
  [...html.matchAll(SCRIPT)]
    .filter(([, attributes]) => !/\ssrc=/i.test(attributes))
    .filter(([, attributes]) => !/\stype=(?!"module")/i.test(attributes))
    .map(([, , code]) => code);

const hashOf = (code) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`;

/** The policy for one finished document. `pictureHosts` are the sites a page
    shows pictures from: the library keeps an item's own address when its
    picture could not be copied here. */
export function policyFor(html, pictureHosts = []) {
  const beacon = html.includes(BEACON_SRC);
  const directives = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      ...new Set(inlineCode(html).map(hashOf)),
      ...(beacon ? [BEACON_SRC] : []),
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", ...pictureHosts],
    "font-src": ["'self'", "data:"],
    // The book fetches a page's pictures again to draw them into its texture.
    "connect-src": ["'self'", "data:", ...pictureHosts, ...(beacon ? [BEACON_REPORTS] : [])],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'none'"],
    // No string is taken as HTML or as script, but for what src/lib/ownMarkup.ts
    // lets in under these names. Browsers without Trusted Types skip both lines.
    "require-trusted-types-for": ["'script'"],
    "trusted-types": MARKUP,
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

/** The document with its policy in place, right after the charset. */
export function withPolicy(html, pictureHosts) {
  if (!CHARSET.test(html)) throw new Error("the shell lost its charset, which the policy follows");
  const policy = policyFor(html, pictureHosts);
  return html.replace(
    CHARSET,
    (charset) =>
      `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
  );
}
