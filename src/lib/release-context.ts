/** Hands a canvas's graphics back once React has taken the canvas away. A
    browser keeps sixteen WebGL contexts at most and takes the oldest when it
    needs another, and the oldest is the book's. Left to the garbage collector,
    the canvases of Ignite and Drift pile up until it is the book that goes.

    A canvas still on the page keeps its context: an effect that runs again on
    the same canvas would be given the same context, already lost. */
export function releaseContext(context: WebGLRenderingContext | WebGL2RenderingContext) {
  const { canvas } = context;
  if (canvas instanceof HTMLCanvasElement && canvas.isConnected) return;
  context.getExtension("WEBGL_lose_context")?.loseContext();
}
