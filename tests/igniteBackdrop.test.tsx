/* The fire behind Ignite is a file of its own, fetched when Ignite is chosen.
   A deploy renames it, so a tab opened before one asks for a file that is
   gone. The book must not close over it. */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/book3d/BookStage", () => ({ BookStage: () => <p>the book</p> }));
vi.mock("@/book3d/stageScene", () => ({ useStageScene: () => null }));

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(() => {
  cleanup();
  vi.doUnmock("@/components/canvasui/Blaze");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openIgnite() {
  const { BookView } = await import("@/routes/BookView");
  const { container } = render(<MemoryRouter><BookView /></MemoryRouter>);
  const ignite = () => screen.getByRole("button", { name: /^Ignite/, hidden: true });
  const read = () => screen.getByRole("button", { name: /^Read/, hidden: true });
  fireEvent.click(read());
  await act(async () => {
    fireEvent.click(ignite());
  });
  return { container, ignite, read };
}

it("lights the fire behind the book", async () => {
  vi.doMock("@/components/canvasui/Blaze", () => ({ Blaze: () => <i data-fire /> }));
  const { container } = await openIgnite();
  await vi.waitFor(() =>
    expect(container.querySelector(".ignite-blaze [data-fire]")).not.toBeNull(),
  );
});

it("keeps the book open when the fire cannot be fetched", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.doMock("@/components/canvasui/Blaze", () => {
    throw new Error("Failed to fetch dynamically imported module");
  });
  const { container, ignite, read } = await openIgnite();
  // React reports the error once a boundary has it.
  await vi.waitFor(() => expect(errors).toHaveBeenCalled());
  expect(screen.getByText("the book")).toBeTruthy();
  expect(container.querySelector(".ignite-blaze")?.childElementCount).toBe(0);
  expect(ignite().getAttribute("aria-pressed")).toBe("true");

  // And the dock still leads out of Ignite.
  fireEvent.click(ignite());
  await act(async () => {
    fireEvent.click(read());
  });
  expect(container.querySelector(".ignite-blaze")).toBeNull();
  expect(screen.getByText("the book")).toBeTruthy();
});
