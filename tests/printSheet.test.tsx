import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { PrintSheet } from "@/routes/PrintSheet";

// jsdom has no matchMedia, which the cover asks about motion.
beforeEach(() => vi.stubGlobal("matchMedia", () => ({ matches: true })));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sheets = (path: string) => {
  const { container } = render(
    <MemoryRouter initialEntries={[path]}>
      <PrintSheet />
    </MemoryRouter>,
  );
  return () => container.querySelectorAll(".print-sheet > .reader__page");
};

describe("print sheet", () => {
  it("lays out both pages of the open spread while the browser prints", () => {
    const pages = sheets("/resume");
    expect(pages()).toHaveLength(0);

    // The browser copies the page when the event returns, so no waiting here.
    act(() => void window.dispatchEvent(new Event("beforeprint")));
    expect(pages()).toHaveLength(2);
    expect(pages()[0]!.textContent).toContain("Northwestern University");

    act(() => void window.dispatchEvent(new Event("afterprint")));
    expect(pages()).toHaveLength(0);
  });

  it("prints the cover on one sheet", () => {
    const pages = sheets("/");
    act(() => void window.dispatchEvent(new Event("beforeprint")));
    expect(pages()).toHaveLength(1);
  });
});
