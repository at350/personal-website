import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { DriftCursor } from "@/components/DriftCursor";
import { IgniteCursor } from "@/components/IgniteCursor";
import { DRIFT_TAP_SLOP } from "@/drift/driftTuning";

/* jsdom draws nothing, so these follow what the cursors ask of WebGL: a drawn
   cursor is a call to drawArrays, and each uniform is known by its name. */
let compiles: boolean;
let draws: number;
let uniforms: Record<string, number[]>;
let frames: FrameRequestCallback[];
let less: boolean;
let mouse: boolean;

const fakeGl = () =>
  new Proxy(
    {},
    {
      get: (_, name) => {
        if (name === "isContextLost") return () => false;
        if (name === "getExtension") return () => null;
        if (name === "getShaderParameter") return () => compiles;
        if (name === "getShaderInfoLog") return () => "no";
        if (name === "getUniformLocation") return (_program: unknown, id: string) => id;
        if (name === "drawArrays") return () => (draws += 1);
        if (typeof name === "string" && name.startsWith("uniform")) {
          return (id: string, ...values: number[]) => (uniforms[id] = values);
        }
        return () => ({});
      },
    },
  );

const root = document.documentElement;
let clock = 1000;

/** Runs the frames asked for so far, and says how many there were. */
const frame = () => {
  const due = frames.splice(0);
  clock += 16;
  due.forEach((run) => run(clock));
  return due.length;
};

const point = (type: string, x: number, y: number, target: EventTarget = document.body) => {
  const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true });
  Object.defineProperty(event, "timeStamp", { value: clock });
  target.dispatchEvent(event);
};

beforeEach(() => {
  compiles = true;
  draws = 0;
  uniforms = {};
  frames = [];
  less = false;
  mouse = true;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    fakeGl as unknown as HTMLCanvasElement["getContext"],
  );
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  vi.stubGlobal("matchMedia", (query: string) =>
    Object.assign(new EventTarget(), {
      matches: query.includes("reduced-motion") ? less : mouse,
    }),
  );
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each([
  ["ignite", IgniteCursor],
  ["drift", DriftCursor],
] as const)("the %s cursor", (mode, Cursor) => {
  it("takes the pointer's place, and gives it back when it goes", () => {
    const { unmount } = render(<Cursor />);
    expect([...root.classList]).toEqual([`${mode}-active`, `${mode}-hides-cursor`]);
    unmount();
    expect(root.className).toBe("");
    draws = 0;
    point("pointermove", 200, 200);
    expect(frame()).toBe(0);
    expect(draws).toBe(0);
  });

  it("leaves the pointer alone when its shader is refused", () => {
    compiles = false;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<Cursor />);
    expect(warn).toHaveBeenCalledOnce();
    expect(root.className).toBe("");
  });

  it("does not hide the pointer of a finger", () => {
    mouse = false;
    render(<Cursor />);
    expect(root.className).toBe(`${mode}-active`);
  });

  it("draws while it is over the paper, and rests over the controls", () => {
    document.body.innerHTML = '<div class="experience-dock"><button>Read</button></div>';
    render(<Cursor />);
    point("pointermove", 200, 200);
    frame();
    expect(draws).toBe(1);
    // It goes on by itself, though the hand is still.
    expect(frame()).toBe(1);
    expect(draws).toBe(2);

    point("pointermove", 20, 20, document.querySelector("button")!);
    frame();
    expect(draws).toBe(2);
    expect(frame()).toBe(0);
  });

  it("goes when the pointer leaves the window", () => {
    render(<Cursor />);
    point("pointermove", 200, 200);
    frame();
    window.dispatchEvent(new Event("blur"));
    frame();
    expect(draws).toBe(1);
    expect(frame()).toBe(0);
  });

  it("is one still picture for a reader who asked for less motion", () => {
    less = true;
    render(<Cursor />);
    expect(root.className).toBe(`${mode}-active`);
    frame();
    point("pointermove", 200, 200);
    expect(draws).toBe(1);
    expect(uniforms.uReducedMotion).toEqual([1]);
    expect(frame()).toBe(0);
  });
});

describe("a press in Drift", () => {
  it("sends a gust only when it ends where it began", () => {
    render(<DriftCursor />);
    const gust = (travel: number) => {
      point("pointermove", 200, 200);
      point("pointerdown", 200, 200);
      point("pointermove", 200 + travel, 200);
      point("pointerup", 200 + travel, 200);
      frame();
      return uniforms.uBurstAge![0]! >= 0;
    };
    expect(gust(DRIFT_TAP_SLOP + 1)).toBe(false);
    expect(gust(DRIFT_TAP_SLOP)).toBe(true);
  });
});
