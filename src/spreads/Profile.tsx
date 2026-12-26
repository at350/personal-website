import type { SpreadFaceProps } from "@/magazine/spread-types";
import { about } from "@/lib/content";
import "@/styles/spreads/profile.css";

/* Personal interests and language, grounded in the candidate profile. */
const POSTER_WORDS = ["GEOCACHES", "FIRE HYDRANTS", "ROADSIDE LANDMARKS", "MANDARIN"] as const;

/** THE PROFILE (pages 06–07). Verso: how I work, in one line and three notes — the emptiness below is deliberate. Recto: the off-hours
 *  poster, white woodtype on ink. */
export function Profile({ face }: SpreadFaceProps) {
  if (face === "recto") {
    // The poster page: ink ground, the off-hours nouns as white woodtype.
    return (
      <div className="profile" data-face="recto" data-page-tone="dark">
        <p className="profile__poster-eyebrow mono-label">Away from the screen</p>
        <ul className="profile__poster" aria-label="Off hours">
          {POSTER_WORDS.map((word) => (
            <li className="profile__poster-row" key={word}>
              <span className="profile__poster-label">
                <span className="profile__poster-word">{word}</span>
                {word === "MANDARIN" && (
                  <span className="profile__poster-context">
                    I speak it fluently and write it well enough to work in.
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="profile" data-face="verso">
      <h2 className="profile__statement">
        I ask a ton of questions before I build anything.
      </h2>

      <ul className="profile__ledger">
        {about.notes.map((note) => (
          <li key={note.label} className="profile__entry">
            <p className="profile__note">{note.text}</p>
          </li>
        ))}
      </ul>

    </div>
  );
}
