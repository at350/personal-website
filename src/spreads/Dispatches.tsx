import { Link } from "react-router";
import type { SpreadFaceProps } from "@/magazine/spread-types";
import { dispatches } from "@/lib/content";
import "@/styles/spreads/dispatches.css";
import "@/styles/spreads/op.css";

const d = new URLSearchParams(location.search).get("d") ?? "a";

const reviews = [
  ["thought I would fall asleep during this but nope turns out lychee transport is quite interesting", "The Lychee Road", 4],
  ["fell asleep", "Song Sung Blue", 1],
  ["all ya had to do was stop for the dog", "Marty Supreme", 4],
  ["the bond between a therapist and their client is unshakable", "Backrooms", 3],
] as const;

function Notes() {
  return (
    <div className="op__notes">
      {dispatches.map((n) => (
        <Link key={n.id} to={`/writing/${n.id}`}>{n.title}</Link>
      ))}
    </div>
  );
}

export function Dispatches({ face }: SpreadFaceProps) {
  const v = face === "verso";
  if (d === "d")
    return (
      <div className="op op--wide" data-face={face}>
        <p>{v ? "With my pencil," : "I wrote myself into being."}</p>
        {v ? null : <span>Percival Everett, <i>James</i></span>}
      </div>
    );
  if (d === "a")
    return v ? (
      <div className="op op--a" data-face={face}>
        <h3>Everyone says that open source is in crisis because of AI-generated code.</h3>
        <p className="op__body">So I went through the contribution guidelines of 91 popular open source projects to see what they actually had to say about AI.</p>
        <a className="op__more" href="https://www.linkedin.com/">Read the rest on LinkedIn</a>
        <Notes />
      </div>
    ) : (
      <div className="op op--red" data-page-tone="dark" data-face={face}>
        <p>If AI makes everyone 10x faster, why is nobody leaving work at noon?</p>
      </div>
    );
  if (d === "b")
    return v ? (
      <div className="op op--b" data-face={face}>
        {reviews.map(([text, film, stars]) => (
          <article key={film}>
            <p>{text}</p>
            <span>{film}, {stars === 1 ? "one star" : stars === 3 ? "three stars" : "four stars"}</span>
          </article>
        ))}
      </div>
    ) : (
      <div className="op op--trust" data-page-tone="dark" data-face={face}>
        <p>never trust the government</p>
        <span>Spider-Man: Brand New Day, five stars</span>
      </div>
    );
  return v ? (
    <div className="op op--c" data-face={face}>
      {dispatches.map((n) => (
        <Link key={n.id} to={`/writing/${n.id}`}><h3>{n.title}</h3></Link>
      ))}
    </div>
  ) : (
    <div className="op op--james" data-face={face}>
      <p>With my pencil, I wrote myself into being.</p>
      <span>Percival Everett, <i>James</i></span>
    </div>
  );
}
