import { useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { standInForCrash } from "@/lib/standInForCrash";

const press = (title: string, text: string) =>
  `<title>${title}</title><div id="root"><div class="entry-press"></div><div class="prerender">${text}</div></div>`;
const pages: Record<string, string> = {
  "/": press("Alan Tai", "the cover"),
  "/writing/a-note": press("A note", "the note"),
};
const reported = vi.fn();

beforeEach(() => {
  // act keeps an uncaught error for itself, and the root is never told.
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  document.documentElement.className = "js";
  document.body.innerHTML = '<div id="root"></div>';
  window.scrollTo = vi.fn();
  vi.stubGlobal("reportError", reported);
  vi.stubGlobal("fetch", vi.fn(async (path: string) => new Response(pages[path] ?? "<p>404</p>")));
});
afterEach(() => {
  vi.unstubAllGlobals();
  reported.mockClear();
  window.history.replaceState(null, "", "/");
});

const root = () => document.getElementById("root")!;

/** An app that draws, then fails on its next draw. */
async function crashAt(path: string) {
  window.history.replaceState(null, "", path);
  let fail = () => {};
  function App() {
    const [broken, setBroken] = useState(false);
    fail = () => setBroken(true);
    if (broken) throw new Error("broken");
    return <main>the app</main>;
  }
  createRoot(root(), { onUncaughtError: standInForCrash }).render(<App />);
  await vi.waitFor(() => expect(root().textContent).toBe("the app"));
  fail();
  await vi.waitFor(() => expect(reported).toHaveBeenCalled());
}

it("shows the printed copy of the page the app stopped on", async () => {
  await crashAt("/writing/a-note");
  await vi.waitFor(() => expect(root().textContent).toBe("the note"));
  expect(document.title).toBe("A note");
  expect(document.documentElement.classList.contains("js")).toBe(false);
});

it("still reports the error", async () => {
  await crashAt("/writing/a-note");
  expect(reported).toHaveBeenCalledWith(expect.objectContaining({ message: "broken" }));
});

it("shows the cover where the address has no page of its own", async () => {
  await crashAt("/no-such-page");
  await vi.waitFor(() => expect(root().textContent).toBe("the cover"));
});

it("gives up quietly when nothing can be fetched", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
  await standInForCrash(new Error("broken"));
  expect(document.documentElement.classList.contains("js")).toBe(true);
});
