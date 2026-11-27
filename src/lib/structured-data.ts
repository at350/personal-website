/* Who the site belongs to, said in the vocabulary search engines read: one
   schema.org graph naming the person and the website, printed as JSON-LD into
   every prerendered head. Every value is read from the content model, so the
   graph can never claim more than the issue itself prints — and a profile
   added to the contact ledger joins `sameAs` on the next build. */

import { about, contact, resume, siteMeta } from "@/lib/content";
import { SITE_URL } from "@/lib/route-meta";

const HOME = `${SITE_URL}/`;
const PERSON_ID = `${SITE_URL}/#person`;
const WEBSITE_ID = `${SITE_URL}/#website`;

export function identityGraph() {
  /* The first portrait is the official one; the first school is the current. */
  const portrait = about.photos[0];
  const school = resume.education[0];

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        url: HOME,
        name: siteMeta.name,
        description: siteMeta.description,
        inLanguage: "en",
        author: { "@id": PERSON_ID },
      },
      {
        "@type": "Person",
        "@id": PERSON_ID,
        name: siteMeta.name,
        url: HOME,
        description: siteMeta.description,
        image: `${SITE_URL}${portrait.src}`,
        affiliation: { "@type": "CollegeOrUniversity", name: school.institution },
        /* The ledger's outbound profiles; the mail link is a way to write,
           not a page about the person. */
        sameAs: contact.links.filter((link) => link.external).map((link) => link.href),
      },
    ],
  };
}

/** JSON for the body of a `<script type="application/ld+json">`. `<`, `>`
    and `&` (and the two JavaScript line terminators) are written as \u
    escapes, which JSON reads back unchanged, so no string in the graph can
    close the script element early or open a comment inside it. */
export function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/gu,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}
