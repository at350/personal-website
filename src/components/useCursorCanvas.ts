import { useEffect, useRef, type RefObject } from "react";
import { releaseContext } from "@/lib/release-context";
import { useRestoredContext } from "@/lib/useRestoredContext";

/** The hand, as the cursors see it: CSS pixels, y down, per second. */
export interface CursorPointer {
  x: number;
  y: number;
  velocityX: number;
  velocityY: number;
  /** The reader asked for less motion: one still picture, no trail. */
  readonly still: boolean;
}

/** How fast the hand went between two samples, and how far a value that
    follows it should move toward that. */
export interface CursorStroke {
  velocityX: number;
  velocityY: number;
  response: number;
}

type Uniforms<Name extends string> = Record<Name, WebGLUniformLocation | null>;
type SharedUniform = "uResolution" | "uDpr" | "uTime" | "uReducedMotion";

/** What one cursor does with the hand. Everything it remembers lives in the
    closure `start` makes, so a rebuilt canvas begins afresh. */
export interface CursorBehaviour<Name extends string> {
  /** Moves the cursor on by `delta` seconds. */
  step(delta: number): void;
  /** Sets the cursor's own uniforms, just before it is drawn. */
  draw(
    context: WebGLRenderingContext,
    uniforms: Uniforms<Name>,
    dpr: number,
  ): void;
  /** Each place the hand passed. `stroke` is null where a pause came first. */
  sampled?(x: number, y: number, stroke: CursorStroke | null): void;
  /** The pointer came onto the paper, from outside it or from a control. */
  entered(): void;
  left(): void;
  /** A press that ended where it began. */
  tapped?(): void;
}

export interface CursorCanvas<Name extends string> {
  /** Names the root classes, the HUD and the query flag of its mode. */
  mode: "ignite" | "drift";
  vertexShader: string;
  fragmentShader: string;
  /** Its own uniforms, besides those every cursor has. */
  uniforms: readonly Name[];
  /** The shader's time: the page's own, or counted from the cursor's first
      frame. */
  clock: "page" | "cursor";
  /** A press stops the hand dead, where otherwise its speed runs on. */
  pressHolds?: boolean;
  /** How far a press may travel, in pixels, and still count as a tap. */
  tapSlop?: number;
  start(pointer: CursorPointer): CursorBehaviour<Name>;
}

function compileShader(context: WebGLRenderingContext, type: number, source: string) {
  const shader = context.createShader(type);
  if (!shader) throw new Error("Unable to allocate a cursor shader.");
  context.shaderSource(shader, source);
  context.compileShader(shader);
  if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) {
    const log = context.getShaderInfoLog(shader) ?? "Unknown shader error.";
    context.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function createProgram(context: WebGLRenderingContext, vertex: string, fragment: string) {
  const vertexShader = compileShader(context, context.VERTEX_SHADER, vertex);
  const fragmentShader = compileShader(context, context.FRAGMENT_SHADER, fragment);
  const program = context.createProgram();
  if (!program) throw new Error("Unable to allocate a cursor program.");
  context.attachShader(program, vertexShader);
  context.attachShader(program, fragmentShader);
  context.linkProgram(program);
  context.deleteShader(vertexShader);
  context.deleteShader(fragmentShader);
  if (!context.getProgramParameter(program, context.LINK_STATUS)) {
    const log = context.getProgramInfoLog(program) ?? "Unknown program error.";
    context.deleteProgram(program);
    throw new Error(log);
  }
  return program;
}

/** Draws `cursor` over the whole window, in place of the pointer. Returns
    nothing when the browser cannot draw it, and the real pointer stays. */
function runCursor<Name extends string>(
  canvas: HTMLCanvasElement,
  cursor: CursorCanvas<Name>,
): (() => void) | undefined {
  const { mode } = cursor;
  const root = document.documentElement;
  // Screenshot-driven QA needs the drawing buffer to survive compositing
  // and rendering to continue in a headless pane that always reports
  // document.hidden; real visitors keep the cheaper discarding swap and the
  // battery-saving hidden-tab pause.
  const qaMode = new RegExp(`[?&]${mode}qa\\b`).test(window.location.search);
  const context = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: qaMode,
    stencil: false,
  });
  if (!context) return;

  let program: WebGLProgram;
  try {
    program = createProgram(context, cursor.vertexShader, cursor.fragmentShader);
  } catch (error) {
    console.warn(`The ${mode} cursor shader could not be initialized.`, error);
    return;
  }
  const corners = context.createBuffer();
  if (!corners) {
    context.deleteProgram(program);
    return;
  }

  context.bindBuffer(context.ARRAY_BUFFER, corners);
  context.bufferData(
    context.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    context.STATIC_DRAW,
  );
  context.useProgram(program);
  const cornerAttribute = context.getAttribLocation(program, "aCorner");
  context.enableVertexAttribArray(cornerAttribute);
  context.vertexAttribPointer(cornerAttribute, 2, context.FLOAT, false, 0, 0);
  context.enable(context.BLEND);
  context.blendEquation(context.FUNC_ADD);
  context.blendFunc(context.ONE, context.ONE_MINUS_SRC_ALPHA);

  const shared: readonly SharedUniform[] = ["uResolution", "uDpr", "uTime", "uReducedMotion"];
  const uniforms = Object.fromEntries(
    [...shared, ...cursor.uniforms].map((name) => [
      name,
      context.getUniformLocation(program, name),
    ]),
  ) as Uniforms<Name | SharedUniform>;

  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointer: CursorPointer = {
    x: -200,
    y: -200,
    velocityX: 0,
    velocityY: 0,
    get still() {
      return reducedMotion.matches;
    },
  };
  const behaviour = cursor.start(pointer);

  let previousPointerTime = 0;
  let visible = false;
  let press: { x: number; y: number; travel: number } | null = null;
  let frameId = 0;
  let previousFrameTime = 0;
  let clockStart = 0;
  let dpr = 1;

  const resize = () => {
    // Soft gas and air need no retina sampling; capping the ratio at 1.5 cuts
    // the full-screen pass by around forty percent on 2x displays with no
    // visible difference.
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
    canvas.style.width = `${window.innerWidth}px`;
    canvas.style.height = `${window.innerHeight}px`;
    context.viewport(0, 0, canvas.width, canvas.height);
  };

  /** `seconds` is for the shader, which holds its own time under `still`. */
  const render = (seconds: number) => {
    context.clearColor(0, 0, 0, 0);
    context.clear(context.COLOR_BUFFER_BIT);
    if (!visible) return;

    context.useProgram(program);
    context.uniform2f(uniforms.uResolution, canvas.width, canvas.height);
    context.uniform1f(uniforms.uDpr, dpr);
    context.uniform1f(uniforms.uTime, seconds);
    context.uniform1f(uniforms.uReducedMotion, pointer.still ? 1 : 0);
    behaviour.draw(context, uniforms, dpr);
    context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
  };

  const frame = (now: number) => {
    frameId = 0;
    if (document.hidden && !qaMode) return;

    const delta = Math.min(
      previousFrameTime ? (now - previousFrameTime) / 1000 : 1 / 60,
      0.05,
    );
    previousFrameTime = now;
    if (cursor.clock === "cursor" && !clockStart) clockStart = now;
    const velocityDecay = Math.exp(-delta * 10.5);
    pointer.velocityX *= velocityDecay;
    pointer.velocityY *= velocityDecay;
    behaviour.step(delta);
    render((now - clockStart) / 1000);

    if (!pointer.still && visible) frameId = window.requestAnimationFrame(frame);
  };

  const wake = () => {
    if (frameId || (document.hidden && !qaMode)) return;
    previousFrameTime = 0;
    frameId = window.requestAnimationFrame(frame);
  };

  /** One still picture, or the next frame of a moving one. */
  const refresh = () => {
    if (pointer.still) render(0);
    else wake();
  };

  const follow = (event: PointerEvent) => {
    // An empty coalesced list still describes one real move: falling back to
    // the event keeps the velocity alive.
    const coalesced = event.getCoalescedEvents?.();
    const samples = coalesced && coalesced.length > 0 ? coalesced : [event];
    for (const sample of samples) {
      const delta = (sample.timeStamp - previousPointerTime) / 1000;
      let stroke: CursorStroke | null = null;
      if (previousPointerTime > 0 && delta > 0.0001 && delta < 0.2) {
        const velocityX = (sample.clientX - pointer.x) / delta;
        const velocityY = (sample.clientY - pointer.y) / delta;
        const response = 1 - Math.exp(-delta * 64);
        pointer.velocityX += (velocityX - pointer.velocityX) * response;
        pointer.velocityY += (velocityY - pointer.velocityY) * response;
        stroke = { velocityX, velocityY, response };
      } else if (delta >= 0.2) {
        pointer.velocityX = 0;
        pointer.velocityY = 0;
      }
      pointer.x = sample.clientX;
      pointer.y = sample.clientY;
      previousPointerTime = sample.timeStamp;
      behaviour.sampled?.(sample.clientX, sample.clientY, stroke);
    }
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  };

  const hold = (event: PointerEvent) => {
    pointer.velocityX = 0;
    pointer.velocityY = 0;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  };

  /** The book's own controls keep the real pointer. */
  const overControls = ({ target }: PointerEvent) =>
    target instanceof Element &&
    target.closest(`.experience-dock, .${mode}-hud, .bstage__nav, .keys`) !== null;

  const show = (shown: boolean) => {
    const enters = shown && !visible;
    visible = shown;
    if (enters) behaviour.entered();
  };

  const onPointerMove = (event: PointerEvent) => {
    follow(event);
    show(!overControls(event) && (event.pointerType !== "touch" || event.pressure > 0));
    if (press) {
      press.travel = Math.max(
        press.travel,
        Math.hypot(pointer.x - press.x, pointer.y - press.y),
      );
    }
    refresh();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (cursor.pressHolds) hold(event);
    else follow(event);
    show(!overControls(event));
    if (event.button === 0) press = { x: pointer.x, y: pointer.y, travel: 0 };
    refresh();
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!press || event.button !== 0) return;
    const { travel } = press;
    press = null;
    follow(event);
    // Never under reduced motion: no frames run there, and what a tap set off
    // would play later, if the preference were lifted.
    if (travel <= (cursor.tapSlop ?? 0) && visible && !overControls(event) && !pointer.still) {
      behaviour.tapped?.();
      wake();
    }
  };

  const hide = () => {
    visible = false;
    pointer.velocityX = 0;
    pointer.velocityY = 0;
    press = null;
    behaviour.left();
    render(0);
  };

  const onPointerOut = (event: PointerEvent) => {
    if (event.relatedTarget === null) hide();
  };

  const onVisibilityChange = () => {
    if (document.hidden && !qaMode) {
      if (frameId) window.cancelAnimationFrame(frameId);
      frameId = 0;
    } else if (visible) {
      refresh();
    }
  };

  const syncPointer = () => {
    root.classList.toggle(
      `${mode}-hides-cursor`,
      finePointer.matches && !pointer.still && !context.isContextLost(),
    );
    refresh();
  };

  root.classList.add(`${mode}-active`);
  syncPointer();
  resize();
  const listening = new AbortController();
  const { signal } = listening;
  window.addEventListener("resize", resize, { signal });
  window.addEventListener("pointermove", onPointerMove, { passive: true, signal });
  window.addEventListener("pointerdown", onPointerDown, { passive: true, signal });
  // Only a cursor that answers a tap follows the hand as it lets go.
  if (behaviour.tapped) {
    window.addEventListener("pointerup", onPointerUp, { passive: true, signal });
  }
  window.addEventListener("blur", hide, { signal });
  document.addEventListener("pointerout", onPointerOut, { signal });
  document.addEventListener("visibilitychange", onVisibilityChange, { signal });
  finePointer.addEventListener("change", syncPointer, { signal });
  reducedMotion.addEventListener("change", syncPointer, { signal });
  wake();

  return () => {
    if (frameId) window.cancelAnimationFrame(frameId);
    listening.abort();
    context.deleteBuffer(corners);
    context.deleteProgram(program);
    releaseContext(context);
    root.classList.remove(`${mode}-active`, `${mode}-hides-cursor`);
  };
}

/** Gives a canvas a cursor to draw. Pass a constant: a new object each render
    would build the cursor again. */
export function useCursorCanvas<Name extends string>(
  cursor: CursorCanvas<Name>,
): RefObject<HTMLCanvasElement | null> {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const restored = useRestoredContext(canvasRef, showPointer);

  useEffect(
    () => (canvasRef.current ? runCursor(canvasRef.current, cursor) : undefined),
    [cursor, restored],
  );

  return canvasRef;
}

const showPointer = () =>
  document.documentElement.classList.remove("ignite-hides-cursor", "drift-hides-cursor");
