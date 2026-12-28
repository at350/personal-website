import { Link, useParams } from "react-router";
import { projects } from "@/lib/content";
import {
  caseStudies,
  caseStudyFor,
  caseStudyPath,
  type CaseFigure,
  type CaseStudy,
} from "@/lib/case-studies";
import { LiftablePicture } from "@/components/LiftablePicture";
import { withBasePath } from "@/lib/basePath";
import { usePageTurn } from "@/lib/pageTurn";
import { useOpenAtTitle } from "@/lib/useOpenAtTitle";
import { NotFound } from "./NotFound";
import "@/styles/case-study.css";

/** The long version of one project, led by its pictures. */
export function CaseStudyPage() {
  const { id } = useParams();
  const titleRef = useOpenAtTitle(id);
  const study = caseStudyFor(id);
  const project = projects.find((entry) => entry.id === id);
  if (!study || !project) return <NotFound />;

  const next = caseStudies[(caseStudies.indexOf(study) + 1) % caseStudies.length]!;
  const links = [...(project.links ?? []), ...(study.links ?? [])];

  return (
    <main className="case">
      <article className="case__sheet">
        <header className="case__head">
          <h1 className="case__title" ref={titleRef} tabIndex={-1}>
            {project.name}
          </h1>
          <p className="case__dek">{study.dek}</p>
        </header>

        <Figure key={study.opening.src} figure={study.opening} opening />

        {study.passages.map(({ text, figures }) => (
          <section className="case__passage" key={text}>
            <p className="case__text">{text}</p>
            {figures && (
              <div className="case__figures">
                {figures.map((figure) => (
                  <Figure key={figure.src} figure={figure} />
                ))}
              </div>
            )}
          </section>
        ))}

        <ul className="case__links">
          {links.map(({ label, href }) => (
            <li key={href}>
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${label} for ${project.name} (opens in a new tab)`}
              >
                {label}
              </a>
            </li>
          ))}
        </ul>

        <footer className="case__foot">
          <Link to="/projects">All projects</Link>
          <NextStudy study={next} />
        </footer>
      </article>
    </main>
  );
}

function NextStudy({ study }: { study: CaseStudy }) {
  const to = caseStudyPath(study.id);
  const turn = usePageTurn(to, "turn");
  return (
    <Link
      className="case__next"
      to={to}
      onClick={turn}
      /* The page under the one that turns should have its picture already. */
      onPointerEnter={() => {
        new Image().src = withBasePath(study.opening.src);
      }}
    >
      <span>Next</span> {projects.find((entry) => entry.id === study.id)?.name}
    </Link>
  );
}

function Figure({ figure, opening = false }: { figure: CaseFigure; opening?: boolean }) {
  return (
    <figure
      className={opening ? "case__figure case__opening" : "case__figure"}
      data-upright={figure.upright || undefined}
    >
      <LiftablePicture
        caption={figure.caption}
        src={withBasePath(figure.src)}
        alt={figure.alt}
        width={figure.width}
        height={figure.height}
        /* A square picture opens the page cropped, never taller than 3:2. */
        style={opening ? { aspectRatio: Math.max(figure.width / figure.height, 1.5) } : undefined}
        loading={opening ? "eager" : "lazy"}
        decoding="async"
      />
      {figure.caption && <figcaption>{figure.caption}</figcaption>}
    </figure>
  );
}
