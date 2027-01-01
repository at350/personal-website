import { useRef } from "react";
import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useRestoredContext } from "@/lib/useRestoredContext";

function Pointer({ onLost }: { onLost: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const restored = useRestoredContext(ref, onLost);
  return <canvas ref={ref} data-restored={restored} />;
}

it("asks for lost graphics back, and builds anew once they are", () => {
  const onLost = vi.fn();
  const { container } = render(<Pointer onLost={onLost} />);
  const canvas = container.querySelector("canvas")!;

  const lost = new Event("webglcontextlost", { cancelable: true });
  act(() => void canvas.dispatchEvent(lost));
  // Without this the browser never gives them back.
  expect(lost.defaultPrevented).toBe(true);
  expect(onLost).toHaveBeenCalledOnce();
  expect(canvas.dataset.restored).toBe("0");

  act(() => void canvas.dispatchEvent(new Event("webglcontextrestored")));
  expect(canvas.dataset.restored).toBe("1");
});
