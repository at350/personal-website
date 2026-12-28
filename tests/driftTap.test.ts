import { afterEach, beforeEach, expect, it } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { DRIFT_TAP_SLOP } from "@/drift/driftTuning";
import type { DriftPointerState } from "@/drift/types";
import { useDriftTap } from "@/drift/useDriftTap";

/* The stage (BookStage.tsx) follows the pointer on the window and shares it by
   reference. These do as it does, a lifted finger included. */
let pointer: DriftPointerState;
let stage: AbortController;

const point = (type: string, x = 0, y = 0) =>
  document.body.dispatchEvent(
    new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true }),
  );
const park = () => Object.assign(pointer, { pressed: false, inside: false });

beforeEach(() => {
  pointer = { x: 0, y: 0, inside: true, pressed: false, pointerType: "touch" };
  stage = new AbortController();
  const { signal } = stage;
  window.addEventListener("pointerdown", () => (pointer.pressed = pointer.inside), { signal });
  window.addEventListener("pointerup", park, { signal });
});
afterEach(() => {
  cleanup();
  stage.abort();
});

const listen = () => renderHook(() => useDriftTap(pointer)).result.current;

it("hears a press and its release with no frame between them", () => {
  const takeTap = listen();
  point("pointerdown", 100, 100);
  expect(takeTap()).toBe(false);
  point("pointerup", 100, 100 + DRIFT_TAP_SLOP);
  expect(takeTap()).toBe(true);
  expect(takeTap()).toBe(false);
});

it("takes a press that strayed for a drag, even when it comes back", () => {
  const takeTap = listen();
  point("pointerdown", 100, 100);
  point("pointermove", 100 + DRIFT_TAP_SLOP + 1, 100);
  point("pointermove", 100, 100);
  point("pointerup", 100, 100);
  expect(takeTap()).toBe(false);
});

it("leaves out a press on the controls, and one that was called off", () => {
  const takeTap = listen();
  pointer.inside = false;
  point("pointerdown");
  point("pointerup");
  expect(takeTap()).toBe(false);

  pointer.inside = true;
  point("pointerdown");
  park();
  point("pointerup");
  expect(takeTap()).toBe(false);
});
