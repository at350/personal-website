import { useLayoutEffect, useRef } from "react";
import { Link, useNavigationType, useParams } from "react-router";
import { dispatches } from "@/lib/content";
import { DropCapText } from "@/components/furniture/DropCapText";
import { EndMark } from "@/components/furniture/EndMark";
import { NotFound } from "./NotFound";
import "@/styles/routes.css";

/** A dispatch as its own quiet reading page, laid over the void. */
export function WritingPage() {
  const { slug } = useParams();
  const dispatch = dispatches.find((d) => d.id === slug);
  const titleRef = useRef<HTMLHeadingElement>(null);
  /* The link that opened the note left with the page it was on. The focus goes
     to the title, so a screen reader reads that and Tab goes on from there. A
     note opened by its address starts at the top, as any page does. It moves
     before the note is drawn, so it is never on nothing in between. */
  const followed = useNavigationType() === "PUSH";
  useLayoutEffect(() => {
    if (followed) titleRef.current?.focus();
  }, [followed, slug]);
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
          <Link to="/writing" className="mono-label">
            ← return to the issue
          </Link>
        </footer>
      </article>
    </main>
  );
}
