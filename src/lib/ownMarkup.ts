/* The site's own markup, for the two places that read some from text. Each
   page's policy (scripts/content-policy.mjs) has the browser refuse any string
   written into it as HTML or script, so words from a feed or an address can
   never become part of the page. Only what goes through here is let in, under
   a name that policy lists. */

/** "first-page": the page printed inside this one for a phone. "printed-copy":
    this site's own page, fetched again after the app stopped. */
export type Markup = "first-page" | "printed-copy";

interface MarkupPolicy {
  createHTML(html: string): string;
}
/* TypeScript does not know of Trusted Types yet. */
interface MarkupPolicies {
  createPolicy(name: Markup, rules: MarkupPolicy): MarkupPolicy;
}

/** The browser gives each name out once. */
const policies = new Map<Markup, MarkupPolicy>();

/** `html` as the browser will take it. Only for text that came from this site. */
export function ownMarkup(name: Markup, html: string): string {
  const { trustedTypes } = window as Window & { trustedTypes?: MarkupPolicies };
  // An older browser asks for no such thing, and takes the text as it is.
  if (!trustedTypes) return html;
  const policy = policies.get(name) ?? trustedTypes.createPolicy(name, { createHTML: (text) => text });
  policies.set(name, policy);
  return policy.createHTML(html);
}
