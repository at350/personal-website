import { afterEach, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { MediaWall } from "@/components/MediaWall";
import { MediaItemSchema } from "@/lib/media/types";

const globals = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

/* Real scheduling, no act(): the question is what the page holds when the
   commit's own task ends, which is when a browser gets to look at it. */
it("never leaves a third column on phone paper for the network to see", { timeout: 30_000 }, async () => {
  globals.IS_REACT_ACT_ENVIRONMENT = false;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(318);
  const items = Array.from({ length: 42 }, (_, i) =>
    MediaItemSchema.parse({
      id: `letterboxd:${i}`,
      source: "letterboxd",
      kind: "film",
      title: `Film ${i}`,
      publishedAt: "2026-08-04T08:04:12.000Z",
      image: { src: `/media/thumbs/${i}.jpg`, alt: `Cover ${i}` },
    }),
  );
  const host = document.body.appendChild(document.createElement("div"));
  const seen: [number, number][] = [];
  new MutationObserver(() => {
    seen.push([
      host.querySelectorAll(".media-col").length,
      new Set([...host.querySelectorAll("img")].map((i) => i.getAttribute("src"))).size,
    ]);
  }).observe(host, { childList: true, subtree: true });
  const root = createRoot(host);
  root.render(
    <MemoryRouter>
      <MediaWall items={items} page="verso" />
    </MemoryRouter>,
  );
  await vi.waitFor(() => expect(seen.at(-1)?.[0]).toBe(2));
  root.unmount();
  expect(seen).toEqual([[2, 14]]);
});
