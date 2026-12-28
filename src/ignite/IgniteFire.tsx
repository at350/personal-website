import { useEffect, useRef } from "react";
import { releaseContext } from "@/lib/release-context";
import { useRestoredContext } from "@/lib/useRestoredContext";
import { FIRE_FRAGMENT, FIRE_SCREEN_FRAGMENT, FIRE_VERTEX } from "./fireShader";

/** Lights the fire on a canvas, and returns what puts it out. */
function lightFire(canvas: HTMLCanvasElement): (() => void) | undefined {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    depth: false,
    stencil: false,
    antialias: false,
    premultipliedAlpha: true,
  });
  if (!gl || gl.isContextLost()) return;

  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error("The Ignite fire's shader failed:", gl.getShaderInfoLog(shader));
    }
    return shader;
  };
  const link = (fragment: string) => {
    const program = gl.createProgram()!;
    for (const shader of [
      compile(gl.VERTEX_SHADER, FIRE_VERTEX),
      compile(gl.FRAGMENT_SHADER, fragment),
    ]) {
      gl.attachShader(program, shader);
      // Marked now, it goes with the program.
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    return program;
  };

  const fire = link(FIRE_FRAGMENT);
  const resolution = gl.getUniformLocation(fire, "uResolution");
  const clock = gl.getUniformLocation(fire, "uTime");
  // Its one texture is always the first, which is where a sampler looks unasked.
  const screen = link(FIRE_SCREEN_FRAGMENT);

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  /* The fire is drawn at half size, into this, and stretched over the window. */
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const target = gl.createFramebuffer();
  let width = 0;
  let height = 0;

  function fitWindow() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const across = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const down = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (width && canvas.width === across && canvas.height === down) return;
    canvas.width = across;
    canvas.height = down;
    width = Math.max(1, Math.floor(across / 2));
    height = Math.max(1, Math.floor(down / 2));
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, width, height, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, target);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, texture, 0);
  }

  let time = 0;
  function draw() {
    gl!.useProgram(fire);
    gl!.uniform2f(resolution, canvas.width, canvas.height);
    gl!.uniform1f(clock, time);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, target);
    gl!.viewport(0, 0, width, height);
    gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);

    gl!.useProgram(screen);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.viewport(0, 0, canvas.width, canvas.height);
    gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
  }

  /* With less motion asked for, the fire is one still picture. */
  const lessMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let last = 0;
  function tick(now: number) {
    frame = 0;
    if (!lessMotion.matches) {
      time += Math.min((now - last) / 1000, 1 / 30);
      frame = requestAnimationFrame(tick);
    }
    last = now;
    draw();
  }
  function start() {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  fitWindow();
  start();
  lessMotion.addEventListener("change", start);
  // Another size empties the canvas, so it is filled again before it is seen.
  const resized = new ResizeObserver(() => {
    fitWindow();
    draw();
  });
  resized.observe(canvas);

  return () => {
    cancelAnimationFrame(frame);
    resized.disconnect();
    lessMotion.removeEventListener("change", start);
    gl.deleteTexture(texture);
    gl.deleteFramebuffer(target);
    gl.deleteProgram(fire);
    gl.deleteProgram(screen);
    gl.deleteBuffer(quad);
    releaseContext(gl);
  };
}

/** The fire behind the book in Ignite. */
export function IgniteFire() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // A reset driver leaves the canvas blank until the fire is lit again.
  const restored = useRestoredContext(canvasRef);

  useEffect(() => {
    if (canvasRef.current) return lightFire(canvasRef.current);
  }, [restored]);

  return <canvas ref={canvasRef} className="ignite-fire" />;
}
