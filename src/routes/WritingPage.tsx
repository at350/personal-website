import { Link, useParams } from "react-router";
import { dispatches } from "@/lib/content";
import { bookLocationForFace, faceForSpread, spreadForRoute } from "@/magazine/folio";
import { useOpenAtTitle } from "@/lib/useOpenAtTitle";
import { DropCapText } from "@/components/furniture/DropCapText";
import { EndMark } from "@/components/furniture/EndMark";
import { NotFound } from "./NotFound";
import "@/styles/routes.css";

/** The colophon lists the notes: the second page of the contact spread. */
const COLOPHON = bookLocationForFace(faceForSpread(spreadForRoute("/colophon")) + 1);

/** A dispatch as its own quiet reading page, laid over the void. */
export function WritingPage() {
  const { slug } = useParams();
  const dispatch = dispatches.find((d) => d.id === slug);
  const titleRef = useOpenAtTitle(slug);
  if (!dispatch) return <NotFound />;

  return (
    <main className="reading">
      <article className="reading__column">
        <p className="mono-label reading__eyebrow">{dispatch.label}</p>
        <h1 className="reading__title" ref={titleRef} tabIndex={-1}>{dispatch.title}</h1>
        <p className="reading__dek">{dispatch.dek}</p>
        <hr className="rule" />
        {dispatch.body.map((paragraph, i) => (
          <p key={i}>
            {i === 0 ? <DropCapText text={paragraph} /> : paragraph}
            {i === dispatch.body.length - 1 ? <EndMark /> : null}
          </p>
        ))}
        <footer className="reading__footer">
          <Link to={COLOPHON.pathname} state={COLOPHON.state} className="mono-label">
            ← return to the issue
          </Link>
        </footer>
      </article>
    </main>
  );
}
