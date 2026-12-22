import { act, cleanup, render, screen } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lateModule } from "@/lib/lateModule";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

class Boundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null };
  static getDerivedStateFromError(error: Error) {
    return { message: error.message };
  }
  render() {
    return this.state.message ? <p>caught {this.state.message}</p> : this.props.children;
  }
}

afterEach(cleanup);

describe("lateModule", () => {
  it("asks for the code once, on the first render that needs it", async () => {
    const code = deferred<{ word: string }>();
    const load = vi.fn(() => code.promise);
    const useLate = lateModule(load);
    const View = () => <p>{useLate()?.word ?? "waiting"}</p>;
    expect(load).not.toHaveBeenCalled();

    const { rerender } = render(<><View /><View /></>);
    rerender(<><View /><View /></>);
    expect(load).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("waiting")).toHaveLength(2);

    await act(async () => code.resolve({ word: "here" }));
    expect(screen.getAllByText("here")).toHaveLength(2);
  });

  it("has the module on the first render once it has arrived", async () => {
    const useLate = lateModule(() => Promise.resolve({ word: "here" }));
    const seen: string[] = [];
    const View = () => {
      const word = useLate()?.word ?? "waiting";
      seen.push(word);
      return <p>{word}</p>;
    };
    render(<View />);
    await act(async () => undefined);
    cleanup();
    seen.length = 0;
    render(<View />);
    expect(seen).not.toContain("waiting");
  });

  it("throws a failed download where the view would have been", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const code = deferred<{ word: string }>();
    const useLate = lateModule(() => code.promise);
    const View = () => <p>{useLate()?.word ?? "waiting"}</p>;
    render(<Boundary><View /></Boundary>);
    await act(async () => code.reject(new Error("no such chunk")));
    expect(screen.getByText("caught no such chunk")).toBeTruthy();
    vi.restoreAllMocks();
  });
});
