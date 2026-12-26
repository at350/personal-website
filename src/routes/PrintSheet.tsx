import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useLocation } from "react-router";
import {
  SPREADS,
  isRenderableFace,
  spreadForBookLocation,
} from "@/magazine/folio";
import { PageFace } from "@/magazine/PageFace";
import "@/styles/print-sheet.css";

/** The pages on show, laid out for a printer. The book is a WebGL canvas and
    the phone's page is a scrolling window, and both come out of a printer
    blank, so while the browser prints, these stand in for them. The linear
    reader prints as it is. */
export function PrintSheet() {
  const location = useLocation();
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    // The browser takes its copy of the page as soon as the event returns.
    const lay = () => flushSync(() => setPrinting(true));
    const clear = () => setPrinting(false);
    window.addEventListener("beforeprint", lay);
    window.addEventListener("afterprint", clear);
    return () => {
      window.removeEventListener("beforeprint", lay);
      window.removeEventListener("afterprint", clear);
    };
  }, []);

  if (!printing) return null;
  const spread = spreadForBookLocation(location.pathname, location.state);
  return (
    <div className="print-sheet">
      {(["verso", "recto"] as const)
        .filter((side) => isRenderableFace(spread, side))
        .map((side) => (
          <div key={`${SPREADS[spread]?.id}:${side}`} className="reader__page">
            <PageFace spread={spread} side={side} mode="reader" />
          </div>
        ))}
    </div>
  );
}
