/* The picture a link to the site carries in a message or a post. A case study
   shares the picture it opens with; every other page shares the issue's plate.

   The build cuts the case studies' cards (scripts/prerender.mjs), as JPEG:
   the pictures themselves are WebP, which some apps that draw links refuse. */

import { caseStudies, caseStudyPath } from "@/lib/case-studies";
import { OG_IMAGE, SITE_URL } from "@/lib/route-meta";

export interface ShareImage {
  url: string;
  type: string;
  width: number;
  height: number;
  alt: string;
}

/** What the build cuts: the picture, and the file it becomes. */
export const shareCuts = caseStudies.map(({ id, opening }) => ({
  source: opening.src,
  file: `/share/${id}.jpg`,
  width: OG_IMAGE.width,
  height: OG_IMAGE.height,
}));

/** The card for a canonical pathname (RouteMeta.path). */
export function shareImageFor(path: string): ShareImage {
  const index = caseStudies.findIndex(({ id }) => caseStudyPath(id) === path);
  const study = caseStudies[index];
  if (!study) return OG_IMAGE;
  const { file, width, height } = shareCuts[index]!;
  return { url: `${SITE_URL}${file}`, type: "image/jpeg", width, height, alt: study.opening.alt };
}
