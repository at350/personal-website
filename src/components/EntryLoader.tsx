import { EditorialTerminal } from "@/components/brand/EditorialTerminal";
import "@/styles/entry-loader.css";

/** What the reader sees until the book is on its canvas: the name, a hairline
    that fills, and how many of the pages it opens on are ready. */
export function EntryLoader({ loaded, total }: { loaded: number; total: number }) {
  const ratio = total === 0 ? 0 : loaded / total;
  return (
    <div className="entry-loader" role="status" aria-live="polite">
      <p className="entry-loader__name">
        ALAN TAI<EditorialTerminal />
      </p>
      <div className="entry-loader__track" aria-hidden>
        <span style={{ transform: `scaleX(${ratio})` }} />
      </div>
      <p className="entry-loader__count mono-label">
        {String(loaded).padStart(2, "0")}/{String(total).padStart(2, "0")}
      </p>
    </div>
  );
}

/** The same loader on an empty stage, for the time before the book's own code
    has arrived. The build prints this into the page as well (prerender/entry),
    so it is up before any script file has arrived. */
export function EntryStage({ pages }: { pages: number }) {
  return (
    <div className="entry-stage" aria-busy>
      <EntryLoader loaded={0} total={pages} />
    </div>
  );
}
