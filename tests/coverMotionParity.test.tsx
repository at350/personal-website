import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";

const mocks = vi.hoisted(() => {
  const cleanup = vi.fn();
  return {
    cleanup,
    play: vi.fn((cover: HTMLElement) => {
      void cover;
      return cleanup;
    }),
  };
});

vi.mock("@/lib/coverEntrance", () => ({ playCoverEntrance: mocks.play }));
vi.mock("@/lib/motion", () => ({ motionOK: () => true }));

import { Cover } from "@/spreads/Cover";

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("cover motion parity", () => {
  it.each(["book", "reader"] as const)(
    "does not render hologram markup on the static %s cover",
    (mode) => {
      const { container } = render(
        <MemoryRouter>
          <Cover face="recto" mode={mode} />
        </MemoryRouter>,
      );

      expect(container.querySelector(".cover2__hologram")).toBeNull();
    },
  );

  it("runs the entrance on a live single-page cover", () => {
    render(
      <MemoryRouter>
        <div className="single__face single__face--under">
          <Cover face="recto" mode="single" />
        </div>
      </MemoryRouter>,
    );

    expect(mocks.play).toHaveBeenCalledOnce();
  });

  it("does not split a cover waiting in the wings", () => {
    render(
      <MemoryRouter>
        <div className="single__face single__face--ready" aria-hidden>
          <Cover face="recto" mode="single" />
        </div>
      </MemoryRouter>,
    );

    expect(mocks.play).not.toHaveBeenCalled();
  });

  it("keeps the live book cover in the same settled state as its texture", () => {
    render(
      <MemoryRouter>
        <Cover face="recto" mode="book" />
      </MemoryRouter>,
    );

    expect(mocks.play).not.toHaveBeenCalled();
  });

  it("plays the reader-mode entrance on the cover and cleans up once", () => {
    const { container, unmount } = render(
      <MemoryRouter>
        <Cover face="recto" mode="reader" />
      </MemoryRouter>,
    );

    expect(mocks.play).toHaveBeenCalledOnce();
    expect(mocks.play.mock.calls[0]?.[0]).toBe(container.querySelector(".cover2"));
    expect(container.querySelectorAll("[data-editorial-terminal]")).toHaveLength(1);

    unmount();
    expect(mocks.cleanup).toHaveBeenCalledOnce();
  });
});
