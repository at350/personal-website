import type { SpreadFaceProps } from "@/magazine/spread-types";
import { items } from "virtual:media-library";
import {
  LIBRARY_FILTERS,
  MediaWall,
  setLibraryFilter,
  useLibraryFilter,
} from "@/components/MediaWall";
import { setMosaicPaused, useMosaicPaused } from "@/components/mosaicDrift";
import "@/styles/spreads/library.css";

/** Stops the drifting wall. The two faces share one pause; recto prints its
    own button only on a phone, where it is a page by itself (library.css). */
function PauseButton() {
  const paused = useMosaicPaused();
  return (
    <button
      type="button"
      className="library__chip library__pause mono-label"
      aria-label={paused ? "Play the moving wall" : "Pause the moving wall"}
      onClick={() => setMosaicPaused(!paused)}
    >
      {paused ? "PLAY" : "PAUSE"}
    </button>
  );
}

/** Pages 14–15 — THE LIBRARY. Verso's chips filter the whole spread. */
export function Library({ face }: SpreadFaceProps) {
  const filter = useLibraryFilter();
  const active = LIBRARY_FILTERS.find((entry) => entry.id === filter);

  return (
    <div className="library" data-face={face}>
      {face === "verso" ? (
        <>
          <header className="library__head">
            <p className="library__context">
              My posts, alongside books, films, and saved work by others.
            </p>
            <div className="library__chips" role="group" aria-label="Filter the library">
              {LIBRARY_FILTERS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="library__chip mono-label"
                  aria-pressed={filter === entry.id}
                  onClick={() => setLibraryFilter(entry.id)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          </header>
          {/* The section mark: the active filter set huge beneath the controls. */}
          <div className="library__mark">
            <p className="library__display" aria-hidden key={filter}>
              {active?.label}
              <span className="library__display-dot">.</span>
            </p>
            <PauseButton />
          </div>
        </>
      ) : (
        <PauseButton />
      )}
      <MediaWall items={items} page={face} />
    </div>
  );
}
