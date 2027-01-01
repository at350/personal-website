import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router";
import { ISSUE } from "@/magazine/issue-map";
import { staticRoutes } from "@/prerender/entry";
import { metaForPath } from "@/lib/route-meta";

afterEach(cleanup);

/* Text on the page is joined by commas, sentences or space. A slash, a middle
   dot, a bar or a long dash with a space on each side is standing in for one. */
const SEPARATOR = /\s[/·|—]\s/;

describe("printed copy", () => {
  it.each(ISSUE.map(({ id, Component }) => [id, Component] as const))("sets %s without separators", (_, Spread) => {
    for (const face of ["verso", "recto"] as const) {
      const { container, unmount } = render(
        <MemoryRouter>
          <Spread face={face} mode="reader" />
        </MemoryRouter>,
      );
      // The library prints other people's titles as they wrote them.
      container.querySelectorAll(".media-plate__title, .media-plate__excerpt").forEach((node) => node.remove());
      expect(container.textContent).not.toMatch(SEPARATOR);
      unmount();
    }
  });

  it("keeps separators out of titles and descriptions", () => {
    for (const route of staticRoutes()) {
      const { title, description } = metaForPath(route);
      expect(title).not.toMatch(SEPARATOR);
      expect(description).not.toMatch(SEPARATOR);
    }
  });
});
