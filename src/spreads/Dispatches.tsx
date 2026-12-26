import { Link } from "react-router";
import type { SpreadFaceProps } from "@/magazine/spread-types";
import { dispatches } from "@/lib/content";
import { withBasePath } from "@/lib/basePath";
import "@/styles/spreads/dispatches.css";

/* Verso (p. 16): the site notes.
   Signature interaction: the mono jump line draws a red underline. */
function DispatchIndex() {
  return (
    <div className="dispatches" data-face="verso">
      <div className="dispatches__entries">
        {dispatches.map((d) => (
          <article className="dispatches__entry" key={d.id}>
            <div className="dispatches__text">
              <h3 className="dispatches__title">{d.title}</h3>
              <p className="dispatches__dek">{d.dek}</p>
              <Link
                className="dispatches__jump"
                to={`/writing/${d.id}`}
                aria-label={`Read it: ${d.title}`}
              >
                Read it
              </Link>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

/* Recto (p. 17): the plate fills the page. */
function DispatchPlate() {
  return (
    <div className="dispatches" data-face="recto">
      <img
        className="dispatches__plate"
        src={withBasePath("/images/editorial/index-letter.webp")}
        alt=""
        decoding="async"
      />
    </div>
  );
}

export function Dispatches({ face }: SpreadFaceProps) {
  return face === "verso" ? <DispatchIndex /> : <DispatchPlate />;
}
