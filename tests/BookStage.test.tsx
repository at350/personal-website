import { togglePersistentInteractionOpenKey } from "@/magazine/persistent-interactions";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BookStage } from "@/book3d/BookStage";

vi.mock("@react-three/fiber", () => ({
  Canvas: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const scene = vi.hoisted(() => ({
  motion: null as null | {
    onSettled: (() => void) | null;
    poseTarget: number;
    onPose: ((pose: number, handoff: number) => void) | null;
    target: number | null;
    hurried: boolean;
    pointerActive: boolean;
    pointerX: number;
    pointerY: number;
    foilPointerX: number;
    foilPointerY: number;
    handoff: number;
  },
  riffle: null as null | { visibleSheets: readonly number[] },
  onRiffleComplete: null as null | (() => void),
  ignite: undefined as
    | undefined
    | {
        active: boolean;
        pointer: { inside: boolean };
      },
  drift: undefined as
    | undefined
    | {
        active: boolean;
        landing: boolean;
        pointer: { inside: boolean };
        onLanded?: () => void;
      },
  onFirstDraw: undefined as undefined | (() => void),
}));

vi.mock("@/book3d/BookScene", () => ({
  BookScene: ({
    motion,
    riffle,
    onRiffleComplete,
    ignite,
    drift,
    onFirstDraw,
  }: {
    motion: NonNullable<typeof scene.motion>;
    riffle: typeof scene.riffle;
    onRiffleComplete: () => void;
    ignite: typeof scene.ignite;
    drift: typeof scene.drift;
    onFirstDraw: () => void;
  }) => {
    scene.motion = motion;
    scene.riffle = riffle;
    scene.onRiffleComplete = onRiffleComplete;
    scene.ignite = ignite;
    scene.drift = drift;
    scene.onFirstDraw = onFirstDraw;
    return null;
  },
}));

/* The scene's chunk, already here, unless a test holds it or its light tables. */
const chunk = vi.hoisted(() => ({ here: true }));
const light = vi.hoisted(() => ({
  ready: true,
  arrive: null as null | (() => void),
}));
vi.mock("@/book3d/stageScene", async () => {
  const module = {
    ...(await import("@/book3d/StageCanvas")),
    lightTablesReady: () => light.ready,
    loadLightTables: () =>
      new Promise<void>((resolve) => {
        light.arrive = () => {
          light.ready = true;
          resolve();
        };
      }),
  };
  return { useStageScene: () => (chunk.here ? module : null) };
});

/* Every face is captured unless a test takes some away. */
const pages = vi.hoisted(() => ({
  missing: new Set<string>(),
  /** Finishes the capture the stage last asked for. */
  arrive: null as null | (() => void),
  /** Lets go of it unfinished, as asking for anything else does. */
  drop: null as null | (() => void),
  /** Captures finish the moment they are asked for. */
  instant: false,
  requested: [] as string[][],
  warming: [] as boolean[],
  /** Times the background was asked to wait for the book to stop moving. */
  deferred: 0,
  forgotten: [] as number[],
  farm: null as null | {
    opening: readonly string[];
    onReady: () => void;
    onProgress: (progress: { loaded: number; total: number }) => void;
  },
}));

vi.mock("@/book3d/pageTextures", () => ({
  CaptureFarm: (props: NonNullable<typeof pages.farm>) => {
    pages.farm = props;
    return null;
  },
  getTextureProgress: (keys: string[]) => ({
    loaded: keys.filter((key) => !pages.missing.has(key)).length,
    total: keys.length,
  }),
  pageTexturesReady: (keys: string[]) => !keys.some((key) => pages.missing.has(key)),
  requestPageTextures: (keys: string[]) => {
    pages.requested.push([...keys]);
    pages.drop?.();
    return new Promise<boolean>((resolve) => {
      pages.drop = () => resolve(false);
      pages.arrive = () => {
        keys.forEach((key) => pages.missing.delete(key));
        resolve(true);
      };
      if (pages.instant || keys.length === 0) pages.arrive();
    });
  },
  allowTextureWarming: (allowed: boolean) => pages.warming.push(allowed),
  deferTextureWarming: () => (pages.deferred += 1),
  forgetSpreadTextures: (spreads: number[]) => pages.forgotten.push(...spreads),
  isSpreadTextureFresh: () => true,
  pageRasterLayout: () => ({
    pageWidth: 640,
    pageHeight: 853.333,
    spreadWidth: 1280,
    scale: 1,
  }),
  prefetchAround: vi.fn(),
  refreshSpreadTextures: vi.fn(),
}));

/* Every mocked face carries an image that jsdom will never load, so the
   overlay-readiness gate stays observable: tests decide when a page's
   pictures "arrive" by firing load events. */
vi.mock("@/magazine/issue-map", () => ({
  ISSUE: Array.from({ length: 11 }, () => ({
    Component: () => <img src="/plate.png" alt="" />,
  })),
}));

function stubMatchMedia() {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((media: string) => ({
      matches: false,
      media,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia,
  );
}

function renderStage(
  targetSpread = 0,
  experienceMode: "read" | "ignite" | "drift" = "read",
  onExperienceModeChange?: (mode: string) => void,
) {
  const onSpreadSettled = vi.fn();
  const view = render(
    <BookStage
      targetSpread={targetSpread}
      onSpreadSettled={onSpreadSettled}
      experienceMode={experienceMode}
      onExperienceModeChange={onExperienceModeChange}
    />,
  );
  const stage = view.container.querySelector(".bstage")!;
  return { ...view, onSpreadSettled, stage };
}

/** Drains the microtask-deferred mode-transition state (the ignite pattern
    both modes share for entering/leaving). */
async function settleModeTransition() {
  await act(async () => {
    await Promise.resolve();
  });
}

/** The scene reports a flat, aligned book — the drift/ignite ready signal. */
async function reportFlatPose() {
  await act(async () => {
    scene.motion?.onPose?.(1, 1);
    await Promise.resolve();
  });
}

function completeTurn() {
  const motion = scene.motion;
  const done = motion?.onSettled;
  if (!motion || !done) throw new Error("No page turn is ready to settle");
  act(() => {
    motion.onSettled = null;
    motion.target = null;
    done();
  });
}

function completeRiffle() {
  const done = scene.onRiffleComplete;
  if (!done) throw new Error("No riffle is ready to settle");
  act(() => done());
}

/** The pages the stage is waiting for land, and it gets to act on them. */
async function pagesArrive() {
  await act(async () => {
    pages.arrive!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function pointerTap(button: HTMLElement, pointerId: number) {
  expect(button.hasAttribute("disabled")).toBe(false);
  const pointer = {
    button: 0,
    pointerId,
    pointerType: "mouse",
    isPrimary: true,
  };
  fireEvent.pointerDown(button, pointer);
  fireEvent.pointerUp(button, pointer);
  fireEvent.click(button, { button: 0, detail: 1 });
}

afterEach(() => {
  cleanup();
  scene.motion = null;
  scene.onRiffleComplete = null;
  scene.ignite = undefined;
  scene.drift = undefined;
  scene.onFirstDraw = undefined;
  chunk.here = true;
  pages.missing.clear();
  pages.arrive = null;
  pages.drop = null;
  pages.deferred = 0;
  pages.forgotten = [];
  pages.instant = false;
  pages.requested = [];
  pages.warming = [];
  pages.farm = null;
  vi.unstubAllGlobals();
});

describe("BookStage page-turn input", () => {
  it("locks navigation and exposes an armed status in Ignite mode", () => {
    stubMatchMedia();
    const { stage } = renderStage(1, "ignite");

    expect(stage.getAttribute("data-experience")).toBe("ignite");
    expect(stage.classList.contains("bstage--ignite")).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Previous spread",
      }).disabled,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Next spread" })
        .disabled,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: /^Contents, / })
        .disabled,
    ).toBe(true);
    // The "?" folds away with the nav: an invisible button is no Tab stop.
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Keyboard shortcuts",
      }).disabled,
    ).toBe(true);
    expect(screen.getByRole("status").textContent).toContain(
      "Flattening the paper",
    );
    expect(
      screen.getByRole("progressbar", { name: "Ignite progress" }).getAttribute(
        "aria-valuenow",
      ),
    ).toBe("0");
    expect(screen.queryByText("Ignite / armed")).toBeNull();
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
  });

  it("locks navigation and floats the leaves once flat in Drift mode", async () => {
    stubMatchMedia();
    const { stage } = renderStage(1, "drift");

    expect(stage.getAttribute("data-experience")).toBe("drift");
    expect(stage.classList.contains("bstage--drift")).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Previous spread",
      }).disabled,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Next spread" })
        .disabled,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: /^Contents, / })
        .disabled,
    ).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Keyboard shortcuts",
      }).disabled,
    ).toBe(true);
    await settleModeTransition();
    // Still flattening: the floating book has not mounted yet.
    expect(screen.getByRole("status").textContent).toContain(
      "Opening the spread",
    );
    expect(scene.drift).toBeUndefined();

    await reportFlatPose();

    expect(stage.classList.contains("bstage--drift-ready")).toBe(true);
    expect(scene.drift?.active).toBe(true);
    expect(scene.drift?.landing).toBe(false);
    expect(screen.getByRole("status").textContent).toContain(
      "Gravity letting go",
    );
  });

  it("lands the leaves through Escape before releasing the page-turn lock", async () => {
    stubMatchMedia();
    const onExperienceModeChange = vi.fn();
    const { rerender, stage } = renderStage(1, "drift", onExperienceModeChange);
    await settleModeTransition();
    await reportFlatPose();
    expect(scene.drift?.active).toBe(true);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onExperienceModeChange).toHaveBeenCalledTimes(1);
    expect(onExperienceModeChange).toHaveBeenLastCalledWith("read");

    // The owner flips the mode; the leaves glide home before anything unlocks.
    await act(async () => {
      rerender(
        <BookStage
          targetSpread={1}
          experienceMode="read"
          onExperienceModeChange={onExperienceModeChange}
        />,
      );
      await Promise.resolve();
    });
    expect(scene.drift?.active).toBe(true);
    expect(scene.drift?.landing).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("Re-collating");
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Next spread" })
        .disabled,
    ).toBe(true);

    act(() => {
      scene.drift?.onLanded?.();
    });
    expect(scene.drift).toBeUndefined();
    expect(stage.classList.contains("bstage--drift")).toBe(false);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Next spread" })
        .disabled,
    ).toBe(false);
  });

  it("lands the drift from Escape even while a button holds focus", async () => {
    stubMatchMedia();
    const onExperienceModeChange = vi.fn();
    renderStage(1, "drift", onExperienceModeChange);
    await settleModeTransition();
    await reportFlatPose();

    // Entering via the dock leaves focus on a button; that keydown target
    // must not swallow the exit key.
    const next = screen.getByRole("button", { name: "Next spread" });
    next.focus();
    fireEvent.keyDown(next, { key: "Escape" });

    expect(onExperienceModeChange).toHaveBeenCalledTimes(1);
    expect(onExperienceModeChange).toHaveBeenLastCalledWith("read");
  });

  it("keeps the cover foil pointer live while the chassis pose is locked", () => {
    stubMatchMedia();
    const { stage } = renderStage(1);
    const motion = scene.motion!;

    fireEvent.pointerMove(stage, { clientX: 700, clientY: 300 });
    const chassisAtLaunch = { x: motion.pointerX, y: motion.pointerY };

    fireEvent.keyDown(window, { key: "ArrowRight", repeat: false });
    fireEvent.pointerMove(stage, { clientX: 200, clientY: 650 });

    expect({ x: motion.pointerX, y: motion.pointerY }).toEqual(chassisAtLaunch);
    expect({ x: motion.foilPointerX, y: motion.foilPointerY }).not.toEqual(
      chassisAtLaunch,
    );
  });

  it("activates interactive tilt only after the first pointer movement", () => {
    stubMatchMedia();
    const { stage } = renderStage();
    const motion = scene.motion!;

    expect(motion.pointerActive).toBe(false);
    fireEvent.pointerMove(stage, { clientX: 720, clientY: 360 });
    expect(motion.pointerActive).toBe(true);
    expect(Number.isFinite(motion.pointerX)).toBe(true);
    expect(Number.isFinite(motion.pointerY)).toBe(true);
  });

  it("continues a held arrow once per settlement until keyup", () => {
    stubMatchMedia();
    const { onSpreadSettled, stage } = renderStage(1);
    onSpreadSettled.mockClear();

    fireEvent.keyDown(window, { key: "ArrowRight", repeat: false });
    expect(stage.getAttribute("aria-busy")).toBe("true");

    for (let repeat = 0; repeat < 8; repeat += 1) {
      fireEvent.keyDown(window, { key: "ArrowRight", repeat: true });
    }
    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "04-05",
    );
    expect(stage.getAttribute("aria-busy")).toBe("true");
    expect(onSpreadSettled).not.toHaveBeenCalled();

    for (let repeat = 0; repeat < 8; repeat += 1) {
      fireEvent.keyDown(window, { key: "ArrowRight", repeat: true });
    }
    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "06-07",
    );
    expect(stage.getAttribute("aria-busy")).toBe("true");
    expect(onSpreadSettled).not.toHaveBeenCalled();

    fireEvent.keyUp(window, { key: "ArrowRight" });
    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "08-09",
    );
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(onSpreadSettled).toHaveBeenCalledTimes(1);
    expect(onSpreadSettled).toHaveBeenLastCalledWith(4);

    fireEvent.keyDown(window, { key: "ArrowRight", repeat: false });
    fireEvent.keyUp(window, { key: "ArrowRight" });
    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "10-11",
    );
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(onSpreadSettled).toHaveBeenCalledTimes(2);
  });

  it("takes the click that ends a drag, and no other", () => {
    stubMatchMedia();
    const { stage } = renderStage(1);
    const link = document.createElement("a");
    const followed = vi.fn((event: Event) => event.preventDefault());
    link.addEventListener("click", followed);
    stage.append(link);
    const x = window.innerWidth / 2;
    const clientY = window.innerHeight / 2;
    const drag = () => {
      fireEvent.pointerDown(stage, { pointerId: 1, button: 0, clientX: x + 100, clientY });
      fireEvent.pointerMove(window, { pointerId: 1, clientX: x + 60, clientY });
      expect(stage.classList.contains("bstage--dragging")).toBe(true);
      fireEvent.pointerUp(window, { pointerId: 1, clientX: x + 60, clientY });
    };

    drag();
    fireEvent.click(link);
    expect(followed).not.toHaveBeenCalled();
    completeTurn();

    // A finger's drag, or one let go outside the window, ends with no click.
    drag();
    fireEvent.pointerDown(link, { pointerId: 2, button: 0 });
    fireEvent.pointerUp(link, { pointerId: 2, button: 0 });
    fireEvent.click(link);
    expect(followed).toHaveBeenCalledTimes(1);
    link.remove();
  });

  it("lifts a page for each rapid tap without waiting for the last one", () => {
    stubMatchMedia();
    const { container, onSpreadSettled, stage } = renderStage(1);
    const next = screen.getByRole("button", { name: "Next spread" });
    const contents = screen.getByRole("button", { name: /^Contents, / });
    const overlay = container.querySelector<HTMLElement>(".bstage__spread")!;
    onSpreadSettled.mockClear();

    pointerTap(next, 1);
    expect(scene.riffle).toBeNull();
    pointerTap(next, 2);
    expect(scene.riffle?.visibleSheets).toEqual([2]);
    pointerTap(next, 3);
    pointerTap(next, 4);
    expect(scene.riffle?.visibleSheets).toEqual([2, 3, 4]);
    expect(overlay.textContent).toContain("10");

    completeTurn();
    expect(contents.textContent).toBe("04-05");
    expect(stage.getAttribute("aria-busy")).toBe("true");
    expect(onSpreadSettled).not.toHaveBeenCalled();

    completeRiffle();
    expect(contents.textContent).toBe("10-11");
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(onSpreadSettled).toHaveBeenCalledTimes(1);
    expect(onSpreadSettled).toHaveBeenLastCalledWith(5);
    expect(scene.motion?.onSettled).toBeNull();
  });

  it("holds a rapid tap back when its page is not captured, and hurries to it", async () => {
    stubMatchMedia();
    pages.missing = new Set(["3:verso", "3:recto"]);
    renderStage(1);
    const next = screen.getByRole("button", { name: "Next spread" });

    pointerTap(next, 1);
    expect(scene.motion?.hurried).toBe(false);
    pointerTap(next, 2);
    expect(scene.riffle).toBeNull();
    expect(scene.motion?.hurried).toBe(true);
    completeTurn();
    await pagesArrive();
    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe("06-07");
  });

  it("counts a tap spanning a settlement exactly once", () => {
    stubMatchMedia();
    const { stage } = renderStage(1);
    const next = screen.getByRole("button", { name: "Next spread" });
    const secondPointer = {
      button: 0,
      pointerId: 2,
      pointerType: "mouse",
      isPrimary: true,
    };

    pointerTap(next, 1);
    fireEvent.pointerDown(next, secondPointer);
    completeTurn();
    fireEvent.pointerUp(next, secondPointer);
    fireEvent.click(next, { button: 0, detail: 1 });

    expect(stage.getAttribute("aria-busy")).toBe("true");
    completeTurn();
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "06-07",
    );
    expect(scene.motion?.onSettled).toBeNull();
  });

  it("preserves the direction of rapid queued taps", () => {
    stubMatchMedia();
    const { stage } = renderStage(4);
    const next = screen.getByRole("button", { name: "Next spread" });
    const previous = screen.getByRole("button", { name: "Previous spread" });

    pointerTap(next, 1);
    pointerTap(previous, 2);

    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "10-11",
    );
    expect(stage.getAttribute("aria-busy")).toBe("true");

    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "08-09",
    );
    expect(stage.getAttribute("aria-busy")).toBe("false");
  });

  it("discards excess taps at a physical boundary", () => {
    stubMatchMedia();
    const { onSpreadSettled, stage } = renderStage(9);
    const next = screen.getByRole("button", { name: "Next spread" });
    const previous = screen.getByRole("button", { name: "Previous spread" });
    onSpreadSettled.mockClear();

    pointerTap(next, 1);
    pointerTap(next, 2);
    pointerTap(next, 3);
    completeTurn();

    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "END",
    );
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(next.hasAttribute("disabled")).toBe(false);
    expect(next.getAttribute("aria-disabled")).toBe("true");
    expect(onSpreadSettled).toHaveBeenCalledTimes(1);
    expect(onSpreadSettled).toHaveBeenLastCalledWith(10);

    pointerTap(previous, 4);
    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "18-19",
    );
    expect(stage.getAttribute("aria-busy")).toBe("false");
  });

  it("stops held navigation when the window loses focus", () => {
    stubMatchMedia();
    const { stage } = renderStage(1);

    fireEvent.keyDown(window, { key: "ArrowRight", repeat: false });
    fireEvent.blur(window);
    completeTurn();

    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "04-05",
    );
  });

  it("keeps valid pointer and keyboard button activation", () => {
    stubMatchMedia();
    const { stage } = renderStage(1);
    const next = screen.getByRole("button", { name: "Next spread" });

    fireEvent.pointerDown(next, {
      button: 0,
      pointerId: 8,
      pointerType: "mouse",
    });
    fireEvent.pointerUp(next, {
      button: 0,
      pointerId: 8,
      pointerType: "mouse",
    });
    fireEvent.click(next, { button: 0, detail: 1 });
    expect(stage.getAttribute("aria-busy")).toBe("true");
    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "04-05",
    );

    next.focus();
    expect(fireEvent.keyDown(next, { key: "Enter" })).toBe(true);
    fireEvent.click(next, { detail: 0 });
    fireEvent.keyUp(next, { key: "Enter" });
    expect(stage.getAttribute("aria-busy")).toBe("true");
    completeTurn();
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "06-07",
    );
  });

  it("does not queue a route echo back to the in-flight source spread", () => {
    stubMatchMedia();
    const { onSpreadSettled, rerender, stage } = renderStage();
    const next = screen.getByRole("button", { name: "Next spread" });

    fireEvent.click(next, { detail: 0 });
    completeTurn();
    expect(onSpreadSettled).toHaveBeenLastCalledWith(1);
    fireEvent.click(next, { detail: 0 });
    rerender(<BookStage targetSpread={1} />);
    completeTurn();

    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "04-05",
    );
  });

  it("queues an intentional return to the in-flight source spread", () => {
    stubMatchMedia();
    const { rerender, stage } = renderStage(1);

    rerender(<BookStage targetSpread={2} />);
    rerender(<BookStage targetSpread={1} />);
    completeTurn();

    expect(stage.getAttribute("aria-busy")).toBe("true");
    completeTurn();
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "02-03",
    );
  });

  it("keeps an external absolute jump queued during a page turn", () => {
    stubMatchMedia();
    const { rerender, stage } = renderStage(1);

    fireEvent.click(screen.getByRole("button", { name: "Next spread" }), {
      detail: 0,
    });
    rerender(<BookStage targetSpread={6} />);
    completeTurn();

    expect(stage.getAttribute("aria-busy")).toBe("true");
    completeRiffle();

    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "12-13",
    );
  });

  it("runs an absolute jump before preserving buffered taps", () => {
    stubMatchMedia();
    const { onSpreadSettled, rerender, stage } = renderStage(1);
    const next = screen.getByRole("button", { name: "Next spread" });
    onSpreadSettled.mockClear();

    pointerTap(next, 1);
    pointerTap(screen.getByRole("button", { name: "Previous spread" }), 2);
    rerender(
      <BookStage targetSpread={6} onSpreadSettled={onSpreadSettled} />,
    );
    completeTurn();

    expect(stage.getAttribute("aria-busy")).toBe("true");
    completeRiffle();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "12-13",
    );
    expect(stage.getAttribute("aria-busy")).toBe("true");

    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "10-11",
    );
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(onSpreadSettled).toHaveBeenCalledTimes(1);
    expect(onSpreadSettled).toHaveBeenLastCalledWith(5);
  });

  it("pre-renders the landing spread in the overlay while paper is in flight", () => {
    stubMatchMedia();
    const { container } = renderStage(1);
    const overlay = container.querySelector<HTMLElement>(".bstage__spread")!;
    // At rest the overlay shows the current spread's folios (pages 02–03).
    expect(overlay.textContent).toContain("02");

    pointerTap(screen.getByRole("button", { name: "Next spread" }), 1);
    // The destination's DOM mounts at launch, so its images and entrance
    // motion settle during the flight, not at the swap...
    expect(overlay.textContent).toContain("04");
    expect(overlay.textContent).not.toContain("02");

    completeTurn();
    // ...and the landing commit leaves that DOM untouched.
    expect(overlay.textContent).toContain("04");
  });

  it("pre-renders a riffle's destination during the jump", () => {
    stubMatchMedia();
    const { rerender, container } = renderStage(1);
    const overlay = container.querySelector<HTMLElement>(".bstage__spread")!;

    rerender(<BookStage targetSpread={6} />);
    expect(overlay.textContent).toContain("12");

    completeRiffle();
    expect(overlay.textContent).toContain("12");
  });

  it("holds the DOM handoff until the landed spread's images settle", async () => {
    stubMatchMedia();
    const { container } = renderStage(1);
    const overlay = container.querySelector<HTMLElement>(".bstage__spread")!;
    const arriveImages = async () => {
      await act(async () => {
        for (const image of Array.from(overlay.querySelectorAll("img"))) {
          fireEvent.load(image);
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };

    // Even a perfectly aligned book keeps the canvas while images are pending.
    act(() => scene.motion?.onPose?.(1, 1));
    expect(overlay.style.opacity).toBe("0");
    expect(overlay.style.pointerEvents).toBe("none");

    await arriveImages();
    act(() => scene.motion?.onPose?.(1, 1));
    expect(overlay.style.opacity).toBe("1");
    expect(overlay.style.visibility).toBe("visible");
    expect(overlay.style.pointerEvents).toBe("auto");

    // A turn re-arms the gate for the incoming spread's freshly mounted DOM.
    pointerTap(screen.getByRole("button", { name: "Next spread" }), 1);
    act(() => scene.motion?.onPose?.(1, 1));
    expect(overlay.style.opacity).toBe("0");
    expect(overlay.style.pointerEvents).toBe("none");

    await arriveImages();
    act(() => scene.motion?.onPose?.(1, 1));
    expect(overlay.style.opacity).toBe("1");
    expect(overlay.style.pointerEvents).toBe("auto");
  });

  it("opens the keys sheet on ? and keeps the arrows off the paper while it shows", () => {
    stubMatchMedia();
    const { stage } = renderStage(1);
    expect(screen.queryByRole("dialog", { name: "Keys" })).toBeNull();

    fireEvent.keyDown(window, { key: "?" });
    const sheet = screen.getByRole("dialog", { name: "Keys" });
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "Keyboard shortcuts" })
        .getAttribute("aria-expanded"),
    ).toBe("true");

    // The arrow is explained on the sheet, not acted on behind it.
    fireEvent.keyDown(window, { key: "ArrowRight", repeat: false });
    fireEvent.keyDown(window, { key: "Home" });
    fireEvent.keyDown(window, { key: "g" });
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "02-03",
    );
    expect(stage.querySelector(".grid-overlay")).toBeNull();

    // A second ? puts the sheet away again, and the arrow is live once more.
    fireEvent.keyDown(window, { key: "?" });
    expect(screen.queryByRole("dialog", { name: "Keys" })).toBeNull();
    fireEvent.keyDown(window, { key: "ArrowRight", repeat: false });
    expect(stage.getAttribute("aria-busy")).toBe("true");
  });

  it("closes the keys sheet on Escape and returns focus to where it was", () => {
    stubMatchMedia();
    renderStage(1);
    const next = screen.getByRole("button", { name: "Next spread" });
    next.focus();

    // "?" toggles even from a button — the interactive-target guard that
    // keeps arrows away from focused controls must not swallow it.
    fireEvent.keyDown(next, { key: "?" });
    const sheet = screen.getByRole("dialog", { name: "Keys" });
    expect(sheet.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Keys" })).toBeNull();
    expect(document.activeElement).toBe(next);
  });

  it("toggles the keys sheet from the nav button without a press-and-click double flip", () => {
    stubMatchMedia();
    renderStage(1);
    const help = screen.getByRole("button", { name: "Keyboard shortcuts" });
    expect(help.getAttribute("aria-expanded")).toBe("false");

    pointerTap(help, 1);
    expect(screen.getByRole("dialog", { name: "Keys" })).toBeTruthy();
    expect(help.getAttribute("aria-expanded")).toBe("true");

    // The outside-press listener must leave the toggle alone, or the
    // pointerdown would close what the click then reopens.
    pointerTap(help, 2);
    expect(screen.queryByRole("dialog", { name: "Keys" })).toBeNull();
    expect(help.getAttribute("aria-expanded")).toBe("false");
  });

  it("puts the keys sheet away on a press beside it and via its close button", () => {
    stubMatchMedia();
    const { stage } = renderStage(1);

    fireEvent.keyDown(window, { key: "?" });
    expect(screen.getByRole("dialog", { name: "Keys" })).toBeTruthy();
    fireEvent.pointerDown(stage, { button: 0, pointerId: 3, pointerType: "mouse" });
    expect(screen.queryByRole("dialog", { name: "Keys" })).toBeNull();

    fireEvent.keyDown(window, { key: "?" });
    fireEvent.click(
      screen.getByRole("button", { name: "Close keyboard shortcuts" }),
    );
    expect(screen.queryByRole("dialog", { name: "Keys" })).toBeNull();
  });

  it("opens the keys sheet over an active drift and lets Escape close it first", async () => {
    stubMatchMedia();
    const onExperienceModeChange = vi.fn();
    renderStage(1, "drift", onExperienceModeChange);
    await settleModeTransition();
    await reportFlatPose();
    expect(scene.drift?.active).toBe(true);

    // The lock keeps the arrows off the paper, not the sheet off the stage.
    fireEvent.keyDown(window, { key: "?" });
    expect(screen.getByRole("dialog", { name: "Keys" })).toBeTruthy();

    // One Escape puts the slip away; only the next one lands the leaves.
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Keys" })).toBeNull();
    expect(onExperienceModeChange).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onExperienceModeChange).toHaveBeenCalledTimes(1);
    expect(onExperienceModeChange).toHaveBeenLastCalledWith("read");
  });

  it("lays the page down for a keyboard and hands it the focus", async () => {
    stubMatchMedia();
    const { container } = renderStage(1);
    const overlay = container.querySelector<HTMLElement>(".bstage__spread")!;
    for (const image of Array.from(overlay.querySelectorAll("img"))) fireEvent.load(image);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    scene.motion!.poseTarget = 0;

    fireEvent.keyDown(document.body, { key: "Tab" });
    expect(scene.motion!.poseTarget).toBe(1);

    const skip = screen.getByRole("button", { name: "Go to the page" });
    skip.focus();
    fireEvent.click(skip);
    // Not before the page is on stage: a hidden one cannot hold the focus.
    act(() => scene.motion?.onPose?.(0.5, 0));
    expect(document.activeElement).toBe(skip);
    act(() => scene.motion?.onPose?.(1, 1));
    expect(document.activeElement).toBe(overlay);

    // A pointer away from the book lets it stand up again.
    fireEvent.pointerMove(container.querySelector(".bstage")!, { clientX: 0, clientY: 0 });
    expect(scene.motion!.poseTarget).toBe(0);
  });

  it("closes the contents menu on Escape while the folio or a row holds focus", () => {
    stubMatchMedia();
    renderStage(1);
    const folio = screen.getByRole("button", { name: /^Contents, / });

    // Opening by click leaves focus on the folio button itself — exactly
    // where the interactive-target guard would otherwise swallow Escape.
    folio.focus();
    fireEvent.click(folio);
    const contents = () => screen.queryByRole("list", { name: "Contents" });
    const rows = () => within(contents()!).getAllByRole("button");
    expect(contents()).toBeTruthy();
    expect(document.activeElement).toBe(folio);
    fireEvent.keyDown(folio, { key: "Escape" });
    expect(contents()).toBeNull();

    // The same from a row of the list, whose focus goes back to the folio.
    fireEvent.click(folio);
    rows()[2]!.focus();
    fireEvent.keyDown(rows()[2]!, { key: "Escape" });
    expect(contents()).toBeNull();
    expect(document.activeElement).toBe(folio);

    // Typing into a field is not the moment to fold a menu.
    fireEvent.click(folio);
    const field = document.createElement("input");
    document.body.appendChild(field);
    field.focus();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(contents()).toBeTruthy();
    field.remove();
  });

  it("marks the open spread in the contents list, and keeps a key press's focus", () => {
    stubMatchMedia();
    renderStage(1);
    const folio = screen.getByRole("button", { name: /^Contents, / });
    fireEvent.click(folio);
    const list = screen.getByRole("list", { name: "Contents" });
    expect(folio.getAttribute("aria-controls")).toBe(list.id);
    const rows = within(list).getAllByRole("button");
    expect(rows.map((row) => row.getAttribute("aria-current"))).toEqual(
      rows.map((_, i) => (i === 1 ? "page" : null)),
    );

    rows[2]!.focus();
    fireEvent.click(rows[2]!, { detail: 0 });
    expect(screen.queryByRole("list", { name: "Contents" })).toBeNull();
    expect(document.activeElement).toBe(folio);
  });

  it("keeps the ? key live in Ignite while the nav button is folded away", async () => {
    stubMatchMedia();
    renderStage(1, "ignite");
    await settleModeTransition();
    const help = screen.getByRole<HTMLButtonElement>("button", {
      name: "Keyboard shortcuts",
    });
    expect(help.disabled).toBe(true);

    fireEvent.keyDown(window, { key: "?" });
    const sheet = screen.getByRole("dialog", { name: "Keys" });
    expect(sheet.contains(document.activeElement)).toBe(true);
    expect(help.getAttribute("aria-expanded")).toBe("true");

    // Closing must not hand focus to the disabled, invisible opener.
    fireEvent.keyDown(sheet, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Keys" })).toBeNull();
    expect(document.activeElement).not.toBe(help);
    expect(document.activeElement).toBe(document.body);
  });

  it("treats the keys sheet as chrome for the drift pointer channel", async () => {
    stubMatchMedia();
    const { stage } = renderStage(1, "drift");
    await settleModeTransition();
    await reportFlatPose();
    const pointer = scene.drift?.pointer;
    expect(pointer).toBeTruthy();

    const at = { clientX: 512, clientY: 384, pointerType: "mouse" };
    fireEvent.pointerMove(stage, at);
    expect(pointer?.inside).toBe(true);

    // Over the open sheet the pointer is reading, not stirring the leaves.
    fireEvent.keyDown(window, { key: "?" });
    const sheet = screen.getByRole("dialog", { name: "Keys" });
    fireEvent.pointerMove(sheet, at);
    expect(pointer?.inside).toBe(false);
    fireEvent.pointerMove(stage, at);
    expect(pointer?.inside).toBe(true);
  });

  it("treats the keys sheet as chrome for the ignite pointer channel", async () => {
    stubMatchMedia();
    const { stage } = renderStage(1, "ignite");
    await settleModeTransition();
    await reportFlatPose();
    const pointer = scene.ignite?.pointer;
    expect(pointer).toBeTruthy();

    // The window's centre lands on the open spread in jsdom's viewport.
    const at = { clientX: 512, clientY: 384, pointerType: "mouse" };
    fireEvent.pointerMove(stage, at);
    expect(pointer?.inside).toBe(true);

    fireEvent.keyDown(window, { key: "?" });
    const sheet = screen.getByRole("dialog", { name: "Keys" });
    fireEvent.pointerMove(sheet, at);
    expect(pointer?.inside).toBe(false);
    fireEvent.pointerMove(stage, at);
    expect(pointer?.inside).toBe(true);
  });

  it("turns a page for a key let go before the paper landed", () => {
    stubMatchMedia();
    const { stage } = renderStage(1);
    const contents = () => screen.getByRole("button", { name: /^Contents, / }).textContent;
    const press = (key: string) => {
      fireEvent.keyDown(window, { key, repeat: false });
      fireEvent.keyUp(window, { key });
    };
    press("ArrowRight");
    press("ArrowRight");
    press("ArrowRight");
    press("ArrowLeft");
    completeTurn();
    expect(contents()).toBe("04-05");
    completeRiffle();
    expect(contents()).toBe("08-09");
    expect(stage.getAttribute("aria-busy")).toBe("true");
    completeTurn();
    expect(contents()).toBe("06-07");
    expect(stage.getAttribute("aria-busy")).toBe("false");
  });

  it("finishes finite taps before resuming a held arrow", () => {
    stubMatchMedia();
    const { stage } = renderStage(1);
    const next = screen.getByRole("button", { name: "Next spread" });

    pointerTap(next, 1);
    pointerTap(next, 2);
    fireEvent.keyDown(window, { key: "ArrowRight", repeat: false });

    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "04-05",
    );
    expect(stage.getAttribute("aria-busy")).toBe("true");

    // The held key's own press went up behind the taps; holding on turns more.
    completeRiffle();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "08-09",
    );
    expect(stage.getAttribute("aria-busy")).toBe("true");

    fireEvent.keyUp(window, { key: "ArrowRight" });
    completeTurn();
    expect(screen.getByRole("button", { name: /^Contents, / }).textContent).toBe(
      "10-11",
    );
    expect(stage.getAttribute("aria-busy")).toBe("false");
  });
});

describe("the gloss light", () => {
  afterEach(() => {
    light.ready = true;
    light.arrive = null;
  });

  it("holds a turn until its tables are here, then lets it go", async () => {
    stubMatchMedia();
    light.ready = false;
    renderStage(1);
    fireEvent.click(screen.getByRole("button", { name: "Next spread" }), { detail: 0 });
    await settleModeTransition();
    expect(scene.motion!.onSettled).toBeNull();
    expect(light.arrive).not.toBeNull();

    await act(async () => {
      light.arrive!();
      await Promise.resolve();
    });
    await settleModeTransition();
    expect(scene.motion!.onSettled).toBeTypeOf("function");
  });
});

describe("BookStage opening before every page is captured", () => {
  const folio = (container: HTMLElement) =>
    container.querySelector(".bstage__folio")!.textContent;
  const loader = (container: HTMLElement) =>
    container.querySelector(".entry-loader");

  it("opens on the faces in front of the reader and drops the loader once they are drawn", () => {
    stubMatchMedia();
    pages.missing = new Set(["3:verso", "3:recto", "4:verso", "9:recto"]);
    const { container, stage } = renderStage(3);

    expect(pages.farm!.opening).toEqual(["3:verso", "3:recto"]);
    expect(loader(container)!.textContent).toContain("00/02");
    expect(stage.getAttribute("aria-busy")).toBe("true");
    expect(scene.motion).toBeNull();

    act(() => pages.farm!.onProgress({ loaded: 1, total: 2 }));
    expect(loader(container)!.textContent).toContain("01/02");

    // Captured: the scene can join the canvas, but nothing is on it yet.
    pages.missing.delete("3:verso");
    pages.missing.delete("3:recto");
    act(() => pages.farm!.onReady());
    expect(scene.motion).not.toBeNull();
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(loader(container)).not.toBeNull();

    act(() => scene.onFirstDraw!());
    expect(loader(container)).toBeNull();
  });

  it("comes back to a bare stage behind the loader, and to a finished one without it", () => {
    stubMatchMedia();
    // Every page is captured, but the reader left before three.js had landed.
    chunk.here = false;
    const early = renderStage(3);
    expect(loader(early.container)!.textContent).toContain("02/02");
    chunk.here = true;
    early.rerender(<BookStage targetSpread={3} onSpreadSettled={() => {}} />);
    expect(loader(early.container)).not.toBeNull();
    act(() => scene.onFirstDraw!());
    expect(loader(early.container)).toBeNull();
    early.unmount();

    expect(loader(renderStage(3).container)).toBeNull();
  });

  it("opens either cover on its one face", () => {
    stubMatchMedia();
    renderStage(0);
    expect(pages.farm!.opening).toEqual(["0:recto"]);
    cleanup();
    renderStage(10);
    expect(pages.farm!.opening).toEqual(["10:verso"]);
  });

  it("holds a turn until the page behind it is captured, then makes it", async () => {
    stubMatchMedia();
    pages.missing = new Set(["2:verso", "2:recto"]);
    const { container, stage } = renderStage(1);

    pointerTap(screen.getByRole("button", { name: "Next spread" }), 1);
    await settleModeTransition();
    expect(scene.motion!.onSettled).toBeNull();
    expect(stage.getAttribute("aria-busy")).toBe("true");
    expect(pages.requested).toEqual([["1:verso", "1:recto", "2:verso", "2:recto"]]);

    await pagesArrive();
    completeTurn();
    expect(folio(container)).toBe("04-05");
  });

  it("makes every queued turn when pages land before the wait was ever drawn", async () => {
    stubMatchMedia();
    // Captured on the spot, so the stage goes from idle to idle: nothing it
    // renders says that the turn it held back can now go.
    pages.instant = true;
    pages.missing = new Set(["2:verso", "2:recto", "3:verso", "3:recto"]);
    const { container } = renderStage(1);

    const next = screen.getByRole("button", { name: "Next spread" });
    await act(async () => {
      pointerTap(next, 1);
      pointerTap(next, 2);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    completeTurn();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    completeTurn();
    expect(folio(container)).toBe("06-07");
  });

  it("captures the sheets a jump flies past before it takes off", async () => {
    stubMatchMedia();
    pages.missing = new Set(["3:recto", "10:verso"]);
    const { container } = renderStage(0);

    fireEvent.keyDown(window, { key: "End" });
    await settleModeTransition();
    expect(scene.onRiffleComplete).not.toBeNull();
    expect(folio(container)).toBe("COVER");
    expect(pages.requested).toHaveLength(1);
    expect(pages.requested[0]).toContain("10:verso");

    await pagesArrive();
    completeRiffle();
    expect(folio(container)).toBe("END");
  });

  it("starts a held pull where it was pressed, and forgets one let go", async () => {
    stubMatchMedia();
    pages.missing = new Set(["2:verso"]);
    const { container, stage } = renderStage(1);
    const edge = container.querySelector(".bstage__edge--fore")!;
    const press = { button: 0, pointerId: 7, clientX: 900, clientY: 300 };

    fireEvent.pointerDown(edge, press);
    await settleModeTransition();
    fireEvent.pointerUp(window, press);
    await pagesArrive();
    expect(stage.classList.contains("bstage--dragging")).toBe(false);

    pages.missing = new Set(["2:verso"]);
    fireEvent.pointerDown(edge, press);
    await settleModeTransition();
    expect(stage.classList.contains("bstage--dragging")).toBe(false);
    await pagesArrive();
    expect(stage.classList.contains("bstage--dragging")).toBe(true);
    fireEvent.pointerUp(window, press);
  });

  it.each([
    { hand: "a flick", from: 900, to: 700, folio: "04-05" },
    { hand: "a twitch", from: 900, to: 880, folio: "02-03" },
    { hand: "a flick the other way", from: 700, to: 900, folio: "02-03" },
  ])("treats $hand that beats its page like one that did not", async ({ from, to, folio: lands }) => {
    stubMatchMedia();
    pages.missing = new Set(["2:verso"]);
    const { container, stage } = renderStage(1);
    const edge = container.querySelector(".bstage__edge--fore")!;
    const hand = { button: 0, pointerId: 7, clientY: 300 };
    fireEvent.pointerDown(edge, { ...hand, clientX: from });
    fireEvent.pointerMove(window, { ...hand, clientX: to });
    fireEvent.pointerUp(window, { ...hand, clientX: to });
    await settleModeTransition();
    expect(folio(container)).toBe("02-03");
    await pagesArrive();
    expect(stage.classList.contains("bstage--dragging")).toBe(false);
    if (lands !== "02-03") completeTurn();
    expect(folio(container)).toBe(lands);
    expect(stage.getAttribute("aria-busy")).toBe("false");
  });

  it("lets Drift float only leaves that are captured on both sides", async () => {
    stubMatchMedia();
    pages.missing = new Set(["8:recto"]);
    const { stage } = renderStage(1, "drift");
    await settleModeTransition();
    expect(pages.requested.at(-1)).toHaveLength(20);

    await reportFlatPose();
    expect(stage.classList.contains("bstage--drift-ready")).toBe(false);

    await pagesArrive();
    await reportFlatPose();
    expect(stage.classList.contains("bstage--drift-ready")).toBe(true);
  });

  it("lights Ignite only once every page it can burn down to is captured", async () => {
    stubMatchMedia();
    pages.missing = new Set(["9:recto"]);
    const { stage } = renderStage(4, "ignite");
    await settleModeTransition();
    await reportFlatPose();
    expect(stage.classList.contains("bstage--ignite-ready")).toBe(false);

    await pagesArrive();
    await reportFlatPose();
    expect(stage.classList.contains("bstage--ignite-ready")).toBe(true);
  });

  it("captures in the background only while the book rests", async () => {
    stubMatchMedia();
    const { rerender } = renderStage(1);
    expect(pages.warming.at(-1)).toBe(true);

    pointerTap(screen.getByRole("button", { name: "Next spread" }), 1);
    expect(pages.warming.at(-1)).toBe(false);
    completeTurn();
    expect(pages.warming.at(-1)).toBe(true);

    rerender(<BookStage targetSpread={2} experienceMode="ignite" />);
    expect(pages.warming.at(-1)).toBe(false);
  });

  it("calls off a turn still waiting for its pages when the reader picks another", async () => {
    stubMatchMedia();
    pages.missing = new Set(["2:verso", "2:recto", "5:verso", "5:recto"]);
    const { container, rerender, stage } = renderStage(1);
    const beat = () =>
      act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

    pointerTap(screen.getByRole("button", { name: "Next spread" }), 1);
    await beat();
    rerender(<BookStage targetSpread={5} />);
    await beat();
    expect(pages.requested[0]).toEqual(["1:verso", "1:recto", "2:verso", "2:recto"]);
    expect(pages.requested[1]).toEqual([]);
    expect(pages.requested.at(-1)).toContain("5:recto");

    await pagesArrive();
    completeRiffle();
    expect(folio(container)).toBe("10-11");
    // And the tap that never took off does not fire after the jump.
    await beat();
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(folio(container)).toBe("10-11");

    // Home, back to the page being read: there is nowhere left to go.
    pages.missing = new Set(["6:verso"]);
    pointerTap(screen.getByRole("button", { name: "Next spread" }), 2);
    await beat();
    rerender(<BookStage targetSpread={4} />);
    rerender(<BookStage targetSpread={5} />);
    await beat();
    expect(stage.getAttribute("aria-busy")).toBe("false");
    expect(folio(container)).toBe("10-11");
  });

  it("hands the book back at once when a mode is called off before its pages are in", async () => {
    stubMatchMedia();
    pages.missing = new Set(["8:recto"]);
    const { rerender, stage } = renderStage(1, "drift");
    await settleModeTransition();
    expect(stage.getAttribute("aria-busy")).toBe("true");
    rerender(<BookStage targetSpread={1} experienceMode="read" />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(pages.requested.at(-1)).toEqual([]);
    expect(stage.getAttribute("aria-busy")).toBe("false");
  });

  it("keeps the background off the thread while the book follows the pointer", () => {
    stubMatchMedia();
    const { stage } = renderStage(1);
    fireEvent.pointerMove(stage, { clientX: 2, clientY: 2 });
    expect(pages.deferred).toBe(1);

    // Over the book: it flattens first, then its live page hides the canvas.
    const over = { clientX: window.innerWidth / 2 + 40, clientY: window.innerHeight / 2 };
    fireEvent.pointerMove(stage, over);
    expect(pages.deferred).toBe(2);
    scene.motion!.handoff = 1;
    fireEvent.pointerMove(stage, over);
    expect(pages.deferred).toBe(2);
    // The move that leaves it starts the tilt, though the page is still up.
    fireEvent.pointerMove(stage, { clientX: 2, clientY: 2 });
    expect(pages.deferred).toBe(3);
  });

  it("comes back to the pages it left, all but the ones another view changed", () => {
    stubMatchMedia();
    renderStage(1).unmount();
    renderStage(1).unmount();
    expect(pages.forgotten).toEqual([]);
    // The reader shows the same notes, and shares which one is open.
    togglePersistentInteractionOpenKey("features", "a-note");
    renderStage(1);
    expect(pages.forgotten).toEqual([4]);
  });

  it("captures nothing in the background before the book itself is drawn", () => {
    stubMatchMedia();
    pages.missing = new Set(["0:recto"]);
    renderStage(0);
    pages.missing.clear();
    act(() => pages.farm!.onReady());
    expect(pages.warming).not.toContain(true);
    act(() => scene.onFirstDraw!());
    expect(pages.warming.at(-1)).toBe(true);
  });
});
