import { useEffect, useRef } from "react";
import { Link } from "react-router";
import gsap from "gsap";
import { SplitText } from "gsap/SplitText";
import { isLiveMode, type SpreadFaceProps } from "@/magazine/spread-types";
import { withBasePath } from "@/lib/basePath";
import { siteMeta } from "@/lib/content";
import { seasonDateline } from "@/lib/season";
import { Barcode } from "@/components/furniture/Barcode";
import { EditorialTerminal } from "@/components/brand/EditorialTerminal";
import { motionOK } from "@/lib/motion";
import "@/styles/spreads/cover.css";

gsap.registerPlugin(SplitText);

const COVER_LINES = [
  { page: "04", text: "a letter", href: "/about" },
  { page: "08", text: "project files", href: "/projects" },
  { page: "12", text: "the resume", href: "/resume" },
] as const;

/* The masthead is the artwork: the name in Tanker, full measure, signed with
   the same editorial terminal the rest of the site reuses. */
export function Cover({ face, mode }: SpreadFaceProps) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // A moving book face is a still texture, so its live DOM twin must also be
    // settled. Keep the entrance for the linear reader, where there is no
    // raster handoff to match.
    if (!isLiveMode(mode) || !motionOK() || !rootRef.current) return;
    // Neighbour pages in the touch reader stay mounted but hidden so their
    // images decode. SplitText measuring a visibility:hidden box throws or
    // jumps type on Safari.
    if (
      rootRef.current.closest(".single__face--ready") ||
      getComputedStyle(rootRef.current).visibility === "hidden"
    ) {
      return;
    }
    const lines = rootRef.current.querySelectorAll(".cover2__word");
    const split = new SplitText(lines, {
      type: "chars",
      ignore: ".editorial-terminal",
    });
    let splitReverted = false;
    const revertSplit = () => {
      if (splitReverted) return;
      splitReverted = true;
      split.revert();
    };
    const tween = gsap.from(split.chars, {
      yPercent: 108,
      duration: 0.9,
      ease: "power4.out",
      stagger: 0.045,
      delay: 0.15,
      clearProps: "transform",
      onComplete: revertSplit,
    });
    const rule = rootRef.current.querySelector(".cover2__rule");
    const ruleTween = rule
      ? gsap.from(rule, {
          scaleX: 0,
          duration: 1.1,
          ease: "power4.inOut",
          delay: 0.5,
          clearProps: "transform",
        })
      : null;
    return () => {
      tween.kill();
      ruleTween?.kill();
      revertSplit();
    };
  }, [mode]);

  if (face === "verso") return null;

  return (
    <div className="cover2" ref={rootRef}>
      <header className="cover2__issue mono-label">
        <span>ISSUE 01</span>
        <span>{seasonDateline()}</span>
      </header>

      <h1 className="cover2__masthead">
        <span className="cover2__word-mask">
          <span className="cover2__word">ALAN</span>
        </span>{" "}
        {/* The masthead is a flex column, so this space never paints. It keeps
            the heading's text "ALAN TAI" for anything that reads the markup as
            text, search engines first, rather than "ALANTAI". */}
        <span className="cover2__word-mask">
          <span className="cover2__word">
            TAI<EditorialTerminal />
          </span>
        </span>
      </h1>

      <figure className="cover2__art" aria-hidden>
        <img
          src={withBasePath("/images/editorial/cover-fold.webp")}
          alt=""
          decoding="async"
        />
      </figure>

      <div className="cover2__rule" aria-hidden />

      <p className="cover2__identity">{siteMeta.description}</p>

      <nav className="cover2__lines" aria-label="In this issue">
        {COVER_LINES.map((line) => (
          <Link key={line.page} className="cover2__line" to={line.href}>
            <span className="cover2__line-no">{line.page}</span>
            <span className="cover2__line-text">{line.text}</span>
          </Link>
        ))}
      </nav>

      <footer className="cover2__foot">
        <span className="mono-label cover2__place">{siteMeta.location}</span>
        <div className="cover2__barcode">
          <Barcode text="ALANTAI.01" height={26} />
        </div>
      </footer>
    </div>
  );
}

export function BackCover({ face }: SpreadFaceProps) {
  if (face === "recto") return null;
  return (
    <div className="back2">
      <p className="back2__mark" aria-hidden>
        TAI<EditorialTerminal />
      </p>
      <p className="back2__issue mono-label">ISSUE 01 / {new Date().getFullYear()}</p>
      <div className="back2__barcode">
        <Barcode text="ALANTAI.01" height={22} />
      </div>
    </div>
  );
}
