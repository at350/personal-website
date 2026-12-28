import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiftablePicture } from "@/components/LiftablePicture";
import { backOnPage, liftedSize } from "@/lib/lift";

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const WIDE = { width: 1600, height: 1000 };

describe("the size a picture is held at", () => {
  it("fits the window where that is larger than the page shows it", () => {
    expect(liftedSize(WIDE, 800, DESKTOP)).toEqual({ width: 1235, height: 772 });
    const screen = liftedSize({ width: 720, height: 1558 }, 151, PHONE);
    expect(screen.height).toBeLessThanOrEqual(PHONE.height - 128);
    expect(screen.width).toBeLessThanOrEqual(PHONE.width);
  });

  it("runs past the sides of a phone that a wide picture already fills", () => {
    const { width, height } = liftedSize(WIDE, 366, PHONE);
    expect(width).toBeGreaterThan(PHONE.width * 2);
    expect(height).toBeLessThanOrEqual(PHONE.height - 128);
  });

  it("is never larger than the picture itself", () => {
    expect(liftedSize({ width: 476, height: 720 }, 280, { width: 2560, height: 1440 }).width).toBe(476);
  });

  it("grows on a phone on its side too, past every edge", () => {
    expect(liftedSize(WIDE, 700, { width: 750, height: 342 }).width).toBe(1050);
  });
});

describe("the way back to the page", () => {
  it("lies on its place exactly, at its size there", () => {
    expect(backOnPage(new DOMRect(100, 50, 800, 500), new DOMRect(20, 300, 400, 250))).toEqual({
      transform: "translate(-280.00px, 125.00px) scale(0.5000)",
      clipPath: "inset(0.00% 0.00%)",
    });
  });

  it("is cut to the part of it that the page shows", () => {
    // A square on the page as a strip twice as wide as it is high.
    const { clipPath } = backOnPage(new DOMRect(0, 0, 800, 800), new DOMRect(0, 0, 400, 200));
    expect(clipPath).toBe("inset(25.00% 0.00%)");
  });
});

describe("a picture that can be lifted", () => {
  beforeEach(() => {
    // jsdom has no modal dialogs.
    Object.assign(HTMLDialogElement.prototype, {
      showModal(this: HTMLDialogElement) {
        this.open = true;
      },
      close(this: HTMLDialogElement) {
        this.open = false;
        this.dispatchEvent(new Event("close"));
      },
    });
  });
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
    Reflect.deleteProperty(Element.prototype, "animate");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const show = () =>
    render(<LiftablePicture src="/a.webp" alt="A probe" width={1600} height={1000} caption="A test." />);
  const lift = () => fireEvent.click(screen.getByRole("button", { name: "A probe See it larger" }));
  const held = () => screen.queryByRole("dialog", { name: "A probe" });

  it("comes up with its caption, and goes back by the button or a press anywhere", () => {
    show();
    expect(held()).toBeNull();
    lift();
    expect(held()!.textContent).toContain("A test.");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(held()).toBeNull();
    lift();
    fireEvent.click(held()!);
    expect(held()).toBeNull();
  });

  it("stays until it has landed, and goes back once", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    let land = () => {};
    const finished = new Promise<void>((resolve) => (land = resolve));
    const animate = vi.fn(() => ({ finished }));
    Object.assign(Element.prototype, { animate });
    show();
    lift();
    animate.mockClear();
    fireEvent(held()!, new Event("cancel", { cancelable: true }));
    const moves = animate.mock.calls.length;
    expect(moves).toBeGreaterThan(0);
    fireEvent.click(held()!);
    expect(animate).toHaveBeenCalledTimes(moves);
    expect(held()).not.toBeNull();
    land();
    await waitFor(() => expect(held()).toBeNull());
  });
});
