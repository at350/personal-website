import { useState } from "react";
import type { FocusEvent } from "react";
import { Link } from "react-router";
import type { SpreadFaceProps } from "@/magazine/spread-types";
import { withBasePath } from "@/lib/basePath";
import "@/styles/spreads/contents.css";

interface Feature {
  no: string;
  route: string;
  title: string;
  dek: string;
  /** Preview plate for the right band; null falls back to the red ✳ mark. */
  image: string | null;
}

const FEATURES: readonly Feature[] = [
  {
    no: "04",
    route: "/about",
    title: "The editor's letter",
    dek: "How a student newsroom led to software",
    image: "/images/editorial/index-letter.webp",
  },
  {
    no: "06",
    route: "/profile",
    title: "The profile",
    dek: "How I work, and what I do away from the screen",
    image: "/images/editorial/index-profile.webp",
  },
  {
    no: "08",
    route: "/projects",
    title: "The projects",
    dek: "From a pill tester to a golf course app",
    image: "/images/editorial/index-projects.webp",
  },
  {
    no: "12",
    route: "/resume",
    title: "The resume",
    dek: "With notes in the margin",
    image: "/images/editorial/index-resume.webp",
  },
];

const DEPARTMENTS = [
  { no: "06", route: "/profile", title: "Profile", section: "News" },
  { no: "08", route: "/projects", title: "Projects", section: "Features" },
  { no: "12", route: "/resume", title: "Resume", section: "Sports" },
  { no: "14", route: "/library", title: "Library", section: "Arts & ent" },
  { no: "16", route: "/writing", title: "Writing", section: "Opinion" },
  { no: "18", route: "/contact", title: "Contact", section: "Letters" },
] as const;

/* Every row on both faces is a real link, not a button that navigates: an
   <a href> is how a crawler reaches /profile, /library and /contact at all.
   The router still turns the page in place when a reader follows one. */

/* Verso — the table of contents is the artwork: four Tanker folios in a rail,
   an empty band at the fore-edge that prints a preview when a row is held. */
function FeaturesPage() {
  const [active, setActive] = useState<number | null>(null);

  const clearUnlessInside = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setActive(null);
  };

  return (
    <div className="contents2" data-face="verso">
      <nav
        className="contents2__rows"
        aria-label="Features"
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") setActive(null);
        }}
        onBlur={clearUnlessInside}
      >
        {FEATURES.map((feature, index) => (
          <Link
            key={feature.no}
            to={feature.route}
            className="contents2__row"
            data-active={active === index || undefined}
            onPointerEnter={() => setActive(index)}
            onPointerDown={() => setActive(index)}
            onFocus={() => setActive(index)}
          >
            <span className="contents2__no" aria-hidden>
              {feature.no}
            </span>
            <span className="contents2__entry">
              <span className="contents2__title">{feature.title}</span>
              <span className="contents2__dek">{feature.dek}</span>
            </span>
          </Link>
        ))}
      </nav>

      <div className="contents2__band" aria-hidden>
        {FEATURES.map((feature, index) => (
          <div
            key={feature.no}
            className="contents2__plate"
            data-feature={feature.no}
            data-open={active === index || undefined}
          >
            {feature.image ? (
              <img
                src={withBasePath(feature.image)}
                alt=""
                loading="lazy"
                decoding="async"
              />
            ) : (
              <span className="contents2__mark" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* Recto — the section index as a hung mono ledger. Nothing else. */
function DepartmentsPage() {
  return (
    <div className="contents2" data-face="recto">
      <nav className="contents2__ledger" aria-label="Sections">
        {DEPARTMENTS.map((dept) => (
          <Link key={dept.no} to={dept.route} className="contents2__dept">
            <span className="contents2__dept-no" aria-hidden>
              {dept.no}
            </span>
            <span className="contents2__dept-title">{dept.title}</span>{" "}
            <span className="contents2__dept-section">{dept.section}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}

export function Contents({ face }: SpreadFaceProps) {
  return face === "verso" ? <FeaturesPage /> : <DepartmentsPage />;
}
