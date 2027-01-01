import { useLayoutEffect, useRef } from "react";
import { useNavigationType } from "react-router";
import { pageArrived } from "./pageTurn";

/** For a page of its own, reached by a link: a note or a case study.

    The link that opened it left with the page it was on, and the browser keeps
    the depth that page was read to. So the page starts at its top, and the
    focus goes to its title: a screen reader reads that, and Tab goes on from
    there. Both happen before the page is drawn, so the reader never sees the
    old place. A page opened by its address, or by Back, is left to the browser.

    `page` is what tells one page from the next where both share a route. */
export function useOpenAtTitle(page: string | undefined) {
  const title = useRef<HTMLHeadingElement>(null);
  const followed = useNavigationType() === "PUSH";
  useLayoutEffect(() => {
    if (followed) {
      window.scrollTo({ top: 0, behavior: "instant" });
      title.current?.focus({ preventScroll: true });
    }
    pageArrived();
  }, [followed, page]);
  return title;
}
