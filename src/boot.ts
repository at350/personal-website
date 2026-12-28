/* Runs in <head>, before the app has downloaded. It asks the question the app
   will ask, which view does this visitor get, names the answer on <html> for
   the stylesheet and the printed first page, and starts that view's code at
   once; without it the browser must download and run the whole entry to learn
   that a second chunk exists. It decides nothing: a wrong guess costs an
   unused download, never a different page. It also stays to see that the app
   arrives, and shows the printed issue when it does not.
   scripts/boot-plugin.mjs compiles this file into index.html. */

import { standInForApp } from "./lib/standInForApp";
import { currentViewMode, type ViewMode } from "./magazine/viewMode";

type Preload = readonly [href: string, as: "script" | "style", low?: 1];
declare const __PRELOADS__: Readonly<Partial<Record<ViewMode, readonly Preload[]>>>;

const page = document.documentElement;
page.classList.add("js");
const view = currentViewMode();
page.dataset.view = view;
for (const [href, as, low] of __PRELOADS__[view] ?? []) {
  const link = document.createElement("link");
  link.rel = as === "script" ? "modulepreload" : "preload";
  link.as = as;
  if (low) link.setAttribute("fetchpriority", "low");
  // Vite requests its chunks and stylesheets with anonymous CORS; a preload in
  // another mode is thrown away.
  link.crossOrigin = "";
  link.href = href;
  document.head.append(link);
}
standInForApp();
