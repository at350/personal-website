/* How far down a long page the reader was, kept in the history entry of that
   visit. The browser puts a reader back by itself only where the page is as
   long as before by the time it loads, and the stack is not: its text waits
   for the app. A new visit is a new entry, so it opens where it always does. */

const REST_MS = 200;

/** The depth this visit was left at, or null for a new one. */
export function keptPlace(): number | null {
  const place: unknown = (history.state as { place?: unknown } | null)?.place;
  return typeof place === "number" ? place : null;
}

/** Notes the depth each time the page comes to rest, and when it is left. */
export function keepPlace(): () => void {
  let resting = 0;
  const note = () => {
    window.clearTimeout(resting);
    resting = 0;
    try {
      history.replaceState({ ...history.state, place: window.scrollY }, "");
    } catch {
      // Safari refuses too many in a row. The next rest will do.
    }
  };
  const onScroll = () => {
    window.clearTimeout(resting);
    resting = window.setTimeout(note, REST_MS);
  };
  /* A busy page can be left before it has reported the last scroll. A reload
     in Chrome has read the entry by pagehide, so it is noted before that too;
     an iPhone has only pagehide. */
  const onLeave = () => {
    if (resting || window.scrollY !== (keptPlace() ?? 0)) note();
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("beforeunload", onLeave);
  window.addEventListener("pagehide", onLeave);
  return () => {
    window.clearTimeout(resting);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("beforeunload", onLeave);
    window.removeEventListener("pagehide", onLeave);
  };
}
