/** A page's content, as opposed to the furniture pinned over it. */
const SCROLLER =
  ":scope > *:not(.running-head):not(.folio):not([data-paper-overlay])";

/** The paper fades behind the folio and running head are honest only on pages
    that actually scroll: painting them over the cover's barcode or the
    colophon's closing mark washes out content that was never going anywhere.
    Tracks where the page's scroller stands and exposes it as data attributes
    the stylesheet keys on. Returns a way to stop. */
export function watchOverflow(front: HTMLElement): () => void {
  const scroller = front.querySelector<HTMLElement>(SCROLLER);
  if (!scroller) return () => undefined;

  const sync = () => {
    const above = scroller.scrollTop > 2;
    const below =
      scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 2;
    front.dataset.overflowTop = above ? "true" : "false";
    front.dataset.overflowBottom = below ? "true" : "false";
    // Without a mouse or a finger, a page only scrolls while it has the focus.
    if (above || below) scroller.tabIndex = 0;
    else scroller.removeAttribute("tabindex");
  };
  sync();

  scroller.addEventListener("scroll", sync, { passive: true });
  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(sync);
    observer.observe(front);
    observer.observe(scroller);
    // Content can grow after mount (images, the library restocking).
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild);
  }
  return () => {
    scroller.removeEventListener("scroll", sync);
    observer?.disconnect();
  };
}
