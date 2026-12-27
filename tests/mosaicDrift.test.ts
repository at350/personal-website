import { afterEach, describe, expect, it } from "vitest";
import {
  holdMosaicDrift,
  mosaicDriftAdvanced,
  mosaicOffset,
  registerMosaicTrack,
  releaseMosaicDrift,
  resetMosaicDrift,
  setMosaicPaused,
  travelToShow,
} from "@/components/mosaicDrift";

/** Just enough of a CSS animation for the clock: a time, a loop, a state. */
function fakeAnimation(duration: number, currentTime = 0) {
  return {
    currentTime,
    playState: "running" as "running" | "paused",
    effect: { getComputedTiming: () => ({ duration }) },
    pause() {
      this.playState = "paused";
    },
    play() {
      this.playState = "running";
    },
  };
}

function trackWith(animation: ReturnType<typeof fakeAnimation> | null) {
  const track = document.createElement("ul");
  track.getAnimations = () => (animation ? [animation as unknown as Animation] : []);
  return track;
}

afterEach(() => {
  setMosaicPaused(false);
  resetMosaicDrift(false);
});

describe("mosaicOffset", () => {
  it("is the keyframes' own travel at that point in the loop", () => {
    expect(mosaicOffset(0.25, false)).toBe(
      "translateY(calc((-50% - var(--mosaic-gap) / 2) * 0.25))",
    );
  });

  it("runs a reversed column from the far end", () => {
    expect(mosaicOffset(0.25, true)).toBe(
      "translateY(calc((-50% - var(--mosaic-gap) / 2) * 0.75))",
    );
  });

  it("leaves a column at the start of its loop untransformed", () => {
    expect(mosaicOffset(0, false)).toBe("");
    expect(mosaicOffset(0, true)).toBe("");
  });
});

describe("the book's hold on the drift", () => {
  it("starts a live column paused at the printed position while held", () => {
    resetMosaicDrift(true);
    const animation = fakeAnimation(30_000, 4_000);
    registerMosaicTrack(trackWith(animation), "all:verso:0", false, false);
    expect(animation.playState).toBe("paused");
    expect(animation.currentTime).toBe(0);
    expect(mosaicDriftAdvanced()).toBe(false);
  });

  it("copies the held offset onto the capture farm's column", () => {
    resetMosaicDrift(true);
    const animation = fakeAnimation(40_000);
    registerMosaicTrack(trackWith(animation), "all:recto:1", true, false);
    const farm = trackWith(null);
    registerMosaicTrack(farm, "all:recto:1", true, true);

    releaseMosaicDrift();
    expect(animation.playState).toBe("running");
    expect(mosaicDriftAdvanced()).toBe(true);

    // Ten seconds of a forty-second loop, plus one whole lap.
    animation.currentTime = 50_000;
    holdMosaicDrift();
    expect(animation.playState).toBe("paused");
    expect(mosaicDriftAdvanced()).toBe(false);
    expect(farm.style.transform).toBe(mosaicOffset(0.25, true));
  });

  it("resumes a remounted live column from where it was held", () => {
    resetMosaicDrift(true);
    const first = fakeAnimation(20_000);
    const unregister = registerMosaicTrack(trackWith(first), "all:verso:2", false, false);
    releaseMosaicDrift();
    first.currentTime = 5_000;
    holdMosaicDrift();
    unregister();

    // The overlay remounts the wall while turning back onto the library.
    const second = fakeAnimation(20_000);
    registerMosaicTrack(trackWith(second), "all:verso:2", false, false);
    expect(second.currentTime).toBe(5_000);
    expect(second.playState).toBe("paused");
  });

  it("never holds a wall outside the book", () => {
    const animation = fakeAnimation(30_000);
    registerMosaicTrack(trackWith(animation), "all:verso:0", false, false);
    expect(animation.playState).toBe("running");
  });
});

describe("the reader's pause", () => {
  it("stops a wall where it stands and lets it move on from there", () => {
    const animation = fakeAnimation(30_000);
    registerMosaicTrack(trackWith(animation), "all:verso:0", false, false);
    animation.currentTime = 12_000;
    setMosaicPaused(true);
    expect(animation.playState).toBe("paused");
    setMosaicPaused(false);
    expect(animation.playState).toBe("running");
    expect(animation.currentTime).toBe(12_000);
  });

  it("outlasts the book's hold and release", () => {
    resetMosaicDrift(true);
    const animation = fakeAnimation(30_000);
    registerMosaicTrack(trackWith(animation), "all:verso:0", false, false);
    releaseMosaicDrift();
    animation.currentTime = 12_000;
    setMosaicPaused(true);
    holdMosaicDrift();
    releaseMosaicDrift();
    expect(animation.playState).toBe("paused");
    expect(animation.currentTime).toBe(12_000);
    // Nothing moved, so the textures captured at the hold are still true.
    expect(mosaicDriftAdvanced()).toBe(false);
  });

  it("does not start a wall the book is holding", () => {
    resetMosaicDrift(true);
    const animation = fakeAnimation(30_000);
    registerMosaicTrack(trackWith(animation), "all:verso:0", false, false);
    setMosaicPaused(true);
    setMosaicPaused(false);
    expect(animation.playState).toBe("paused");
    releaseMosaicDrift();
    expect(animation.playState).toBe("running");
  });

  it("holds a column that arrives later, such as after a new filter", () => {
    setMosaicPaused(true);
    const animation = fakeAnimation(30_000);
    registerMosaicTrack(trackWith(animation), "film:verso:0", false, false);
    expect(animation.playState).toBe("paused");
  });
});

describe("a wall on a phone page out of sight", () => {
  function sheetWith(animation: ReturnType<typeof fakeAnimation>, role: string) {
    const sheet = document.createElement("div");
    sheet.className = "single__sheet";
    sheet.dataset.role = role;
    const track = trackWith(animation);
    sheet.append(track);
    return { sheet, track };
  }
  /** The view changes the role; the wall hears of it a microtask later. */
  const turn = async (sheet: HTMLElement, role: string) => {
    sheet.dataset.role = role;
    await Promise.resolve();
  };

  it("waits until its page is turned to, and stops where it was after", async () => {
    const animation = fakeAnimation(30_000);
    const { sheet, track } = sheetWith(animation, "idle");
    registerMosaicTrack(track, "all:verso:0", false, false);
    expect(animation.playState).toBe("paused");

    await turn(sheet, "leaf");
    expect(animation.playState).toBe("running");
    await turn(sheet, "under");
    expect(animation.playState).toBe("running");

    animation.currentTime = 12_000;
    await turn(sheet, "idle");
    expect(animation.playState).toBe("paused");
    await turn(sheet, "under");
    expect(animation.currentTime).toBe(12_000);
  });

  it("stays still under the reader's pause, and out of sight after it", async () => {
    const animation = fakeAnimation(30_000);
    const { sheet, track } = sheetWith(animation, "idle");
    registerMosaicTrack(track, "all:verso:0", false, false);
    setMosaicPaused(true);
    await turn(sheet, "under");
    expect(animation.playState).toBe("paused");
    await turn(sheet, "idle");
    setMosaicPaused(false);
    expect(animation.playState).toBe("paused");
  });

  it("is no longer followed once the column leaves", async () => {
    const animation = fakeAnimation(30_000);
    const { sheet, track } = sheetWith(animation, "idle");
    registerMosaicTrack(track, "all:verso:0", false, false)();
    await turn(sheet, "under");
    expect(animation.playState).toBe("paused");
  });
});

describe("travelToShow", () => {
  const FRAME = 400;
  const LOOP = 2000;
  const show = (travelled: number, top: number, height = 100) =>
    travelToShow(travelled, { top, height }, FRAME, LOOP);

  it("leaves a column alone whose plate is already whole in the window", () => {
    expect(show(500, 650)).toBe(500);
  });

  it("goes no further than it must, up or down, and leaves room for the ring", () => {
    expect(show(0, 1000)).toBe(1000 + 100 + 28 - FRAME);
    expect(show(1500, 1000)).toBe(1000 - 28);
  });

  it("shows the first plate from the top, and the top of one taller than the window", () => {
    expect(show(900, 0)).toBe(0);
    expect(show(0, 700, 600)).toBe(700);
  });

  it("never reaches the seam, where the loop would start again", () => {
    expect(show(0, 1995, FRAME)).toBeLessThan(LOOP);
  });
});

describe("a plate the keyboard is on", () => {
  const box = (top: number, height: number) => () => ({ top, height }) as DOMRect;

  /** A column with a 400px window and a 1000px copy, its plate 600px down. */
  function column(animation: ReturnType<typeof fakeAnimation>, scale = 1, byKeyboard = true) {
    const frame = document.createElement("div");
    const track = trackWith(animation);
    track.innerHTML = '<li data-copy="0"><a href="#">Plate</a></li><li data-copy="1"></li>';
    frame.append(track);
    document.body.append(frame);
    const plate = track.querySelector("a")!;
    const matches = plate.matches.bind(plate);
    plate.matches = ((selector: string) =>
      selector === ":focus-visible" ? byKeyboard : matches(selector)) as typeof plate.matches;
    plate.scrollIntoView = () => {};
    plate.getBoundingClientRect = box(600 * scale, 100 * scale);
    track.getBoundingClientRect = box(0, 2000 * scale);
    Object.defineProperty(track, "offsetHeight", { value: 2000 });
    Object.defineProperty(frame, "clientHeight", { value: 400 });
    Object.defineProperty(track.lastElementChild!, "offsetTop", { value: 1000 });
    return { frame, track, plate };
  }

  it("is brought into the window, and the column waits until the focus leaves", () => {
    const animation = fakeAnimation(10_000);
    const { frame, track, plate } = column(animation);
    const leave = registerMosaicTrack(track, "all:verso:0", false, false);
    frame.scrollTop = 300;
    plate.focus();
    // 600 + 100 + 28 of room - 400 of window = 328 of the 1000 it travels.
    expect(animation.currentTime).toBeCloseTo(3_280);
    expect(animation.playState).toBe("paused");
    expect(frame.scrollTop).toBe(0);
    expect(mosaicDriftAdvanced()).toBe(true);
    plate.blur();
    expect(animation.playState).toBe("running");
    leave();
  });

  it("is found on a reversed column, and on a page the book has scaled", () => {
    const animation = fakeAnimation(10_000, 9_999);
    const { track, plate } = column(animation, 0.5);
    const leave = registerMosaicTrack(track, "all:verso:1", true, false);
    animation.currentTime = 9_999;
    plate.focus();
    expect(animation.currentTime).toBeCloseTo(6_720);
    leave();
  });

  it("stays still through a pause the reader asked for", () => {
    const animation = fakeAnimation(10_000);
    const { track, plate } = column(animation);
    const leave = registerMosaicTrack(track, "all:verso:0", false, false);
    setMosaicPaused(true);
    plate.focus();
    expect(animation.currentTime).toBeCloseTo(3_280);
    plate.blur();
    expect(animation.playState).toBe("paused");
    leave();
  });

  it("does not stop the column for a press", () => {
    const animation = fakeAnimation(10_000);
    const { track, plate } = column(animation, 1, false);
    const leave = registerMosaicTrack(track, "all:verso:0", false, false);
    plate.focus();
    expect(animation.playState).toBe("running");
    expect(animation.currentTime).toBe(0);
    leave();
  });
});
