import { describe, expect, it, vi } from "vitest";
import type { BookMotion } from "@/book3d/bookMotion";
import { stepTurn } from "@/book3d/turnSpring";

const FRAME = 1 / 60;

/** A leaf in flight, with only the parts of the motion the spring reads. */
function leafInFlight(over: Partial<BookMotion> = {}): BookMotion {
  return {
    leaf: 3,
    progress: 0,
    velocity: 0,
    target: 1,
    dragTarget: 0,
    dragging: false,
    released: false,
    sheetEnergy: 0,
    settleHold: 0,
    swapReady: false,
    onSettled: null,
    ...over,
  } as BookMotion;
}

/** Steps until the turn lands, and returns the frames that took. */
function land(motion: BookMotion, dt = FRAME) {
  let frames = 0;
  while (motion.target !== null && frames < 600) {
    stepTurn(motion, dt);
    frames += 1;
  }
  return frames;
}

describe("a leaf on its way over", () => {
  it.each([60, 30])("lands flat, and says so once, at %i frames a second", (fps) => {
    const onSettled = vi.fn();
    const motion = leafInFlight({ onSettled });
    const seconds = land(motion, 1 / fps) / fps;

    expect(seconds).toBeLessThan(1.2);
    expect(motion).toMatchObject({ progress: 1, velocity: 0, target: null, swapReady: true });
    for (let frame = 0; frame < 10; frame += 1) stepTurn(motion, 1 / fps);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it("falls back to the side it came from when it was let go early", () => {
    const motion = leafInFlight({ progress: 0.3, target: 0, released: true });
    land(motion);
    expect(motion).toMatchObject({ progress: 0, target: null });
  });

  it("goes over more gently after a hand than after a tap", () => {
    const tapped = leafInFlight();
    const released = leafInFlight({ released: true });
    for (let frame = 0; frame < 10; frame += 1) {
      stepTurn(tapped, FRAME);
      stepTurn(released, FRAME);
    }
    expect(released.progress).toBeLessThan(tapped.progress);
  });

  it("gets out of the way of the next page, wherever it was", () => {
    for (const over of [{}, { released: true }, { sheetEnergy: 1000 }, { progress: 0.6, velocity: 2 }]) {
      const hurried = land(leafInFlight({ ...over, hurried: true }));
      expect(hurried).toBeLessThan(land(leafInFlight(over)) * 0.8);
    }
  });

  it("does not land while the paper itself still moves", () => {
    const still = leafInFlight();
    const waving = leafInFlight({ sheetEnergy: 1000 });
    expect(land(waving)).toBeGreaterThan(land(still));
  });

  it("can be given its next turn by the one that lands", () => {
    const motion = leafInFlight();
    motion.onSettled = () => {
      motion.target = 0;
    };
    while (motion.target === 1) stepTurn(motion, FRAME);
    expect(motion.target).toBe(0);
  });
});

describe("a leaf in the hand", () => {
  it("comes after the hand, never past the spine or flat", () => {
    const motion = leafInFlight({ dragging: true, target: null, dragTarget: 1 });
    stepTurn(motion, FRAME);
    expect(motion.progress).toBeGreaterThan(0);
    expect(motion.progress).toBeLessThan(0.5);
    for (let frame = 0; frame < 60; frame += 1) {
      stepTurn(motion, FRAME);
      expect(motion.progress).toBeLessThanOrEqual(1);
    }
    expect(motion.progress).toBeCloseTo(1, 2);
    expect(motion.swapReady).toBe(false);
  });
});

it("leaves a book with no leaf up alone", () => {
  const motion = leafInFlight({ leaf: null });
  stepTurn(motion, FRAME);
  expect(motion.progress).toBe(0);
});
