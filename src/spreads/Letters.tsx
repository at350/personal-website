import type { ReactNode } from "react";
import { Link } from "react-router";
import type { SpreadFaceProps } from "@/magazine/spread-types";
import { contact, dispatches } from "@/lib/content";
import "@/styles/spreads/letters.css";

const COLOPHON_ENTRIES: ReadonlyArray<{ term: string; desc: ReactNode }> = [
  {
    term: "Set in",
    desc: (
      <>
        Zodiak and Tanker by the Indian Type Foundry, Newsreader by Production
        Type, Apfel Grotezk by Collletttivo and Server Mono by Internet
        Development Studio Co.
      </>
    ),
  },
  {
    term: "Paper",
    desc: <>White, with near-black ink and one red.</>,
  },
  {
    term: "Press",
    desc: (
      <>
        React, Vite and three.js. I built the page turn from scratch.
      </>
    ),
  },
  {
    term: "Proofs",
    desc: (
      <>
        Press <kbd className="colophon__key">g</kbd> to see the grid, or{" "}
        <kbd className="colophon__key">?</kbd> for the other keys.
      </>
    ),
  },
  {
    term: "Issue",
    desc: <>The first, published in August 2026.</>,
  },
  {
    term: "Notes",
    desc: dispatches.map((note) => (
      <Link className="colophon__note" key={note.id} to={`/writing/${note.id}`}>
        {note.title}
      </Link>
    )),
  },
];

/* Verso (p. 16): the contact ledger.
   Signature interaction: whole-row links; the label prints red on approach. */
function LettersPage() {
  return (
    <div className="letters" data-face="verso">
      <h2 className="letters__heading">{contact.heading}</h2>

      <nav className="letters__ledger" aria-label="Ways to reach Alan Tai">
        <ul>
          {contact.links.map((link) => (
            <li className="letters__li" key={link.kind}>
              <a
                className="letters__row"
                data-kind={link.kind}
                href={link.href}
                {...(link.external
                  ? { target: "_blank", rel: "noreferrer" }
                  : {})}
              >
                <span className="letters__label">{link.label}</span>
                <span className="letters__value">{link.display}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

/* Recto (p. 17): the imprint page, which also lists the site notes. */
function ColophonPage() {
  return (
    <div className="letters letters--colophon" data-face="recto">
      <p className="letters__mark mono-label">Colophon</p>

      <dl className="colophon">
        {COLOPHON_ENTRIES.map((entry) => (
          <div className="colophon__row" key={entry.term}>
            <dt className="colophon__term mono-label">{entry.term}</dt>
            <dd className="colophon__desc">{entry.desc}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function Letters({ face }: SpreadFaceProps) {
  return face === "verso" ? <LettersPage /> : <ColophonPage />;
}
