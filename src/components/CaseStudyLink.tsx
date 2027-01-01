import { Link } from "react-router";
import { caseStudyFor, caseStudyPath } from "@/lib/case-studies";
import type { Project } from "@/lib/content-types";
import { usePageTurn } from "@/lib/pageTurn";

/** The way into a project's case study, the same on every page that names it. */
export function CaseStudyLink({ project }: { project: Project }) {
  const open = usePageTurn(caseStudyPath(project.id), "lay");
  if (!caseStudyFor(project.id)) return null;
  return (
    <Link
      className="proj-case"
      to={caseStudyPath(project.id)}
      onClick={open}
      aria-label={`Read the case study: ${project.name}`}
    >
      Read the case study
    </Link>
  );
}
