/* What a visitor gets when the app stops part way. React takes everything it
   drew off the page after an error nobody caught, which left a white sheet, or
   the last page under a new address. An extension that moves the page's
   elements about is enough: React then cannot find the one it has to remove.

   The issue printed in the page went with the app's first draw, so it is
   fetched again. Its links are plain links, and the next one starts the app
   afresh. */

import { withBasePath } from "./basePath";
import { ownMarkup } from "./ownMarkup";
import { showPrinted } from "./standInForApp";

/** Reads the printed copy of a page, or null if there is none to be had. */
async function printedAt(address: string) {
  try {
    const text = await (await fetch(address)).text();
    const page = new DOMParser().parseFromString(ownMarkup("printed-copy", text), "text/html");
    const issue = page.querySelector("#root > .prerender");
    return issue && { issue, title: page.title };
  } catch {
    return null;
  }
}

/** Puts the printed copy of this page where the app was. For createRoot's
    onUncaughtError. */
export async function standInForCrash(error: unknown): Promise<void> {
  // As React does when nobody asks to be told.
  if (typeof reportError === "function") reportError(error);
  else console.error(error);

  // An address with no page of its own has the cover to fall back on.
  const printed = (await printedAt(window.location.pathname)) ?? (await printedAt(withBasePath("/")));
  if (!printed) return;
  document.getElementById("root")!.replaceChildren(printed.issue);
  document.title = printed.title;
  window.scrollTo({ top: 0, behavior: "instant" });
  showPrinted();
}
