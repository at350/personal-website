import { StrictMode, type ReactNode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const raster = vi.hoisted(() => ({
  rasterizeFace: vi.fn(),
  rasterizeWithHtmlToImage: vi.fn(),
  /** jsdom loads no images, so only the test that plays their part shows any. */
  pictures: [] as string[],
}));

vi.mock("@/book3d/faceRaster", async (original) => ({
  ...(await original<object>()),
  rasterizeFace: raster.rasterizeFace,
}));
vi.mock("@/book3d/htmlToImageRaster", () => ({
  rasterizeWithHtmlToImage: raster.rasterizeWithHtmlToImage,
}));
vi.mock("@/magazine/issue-map", () => ({
  ISSUE: Array.from({ length: 11 }, (_, spread) => ({
    Component: () => (
      <div>
        <p>spread {spread}</p>
        {raster.pictures.map((src) => (
          <img key={src} src={src} alt="" loading="lazy" />
        ))}
      </div>
    ),
    settlesAfterMount: spread === 7,
  })),
}));

import { ALL_PAGE_KEYS, facesByDistance } from "@/book3d/pageFaces";

/** Each test has a store of its own, and a clock that moves only when told to:
    nothing one leaves under way reaches the next, and a busy machine changes
    neither what happens nor in which order. */
let store: typeof import("@/book3d/pageTextures");

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const canvas = () => {
  const drawn = document.createElement("canvas");
  drawn.width = 4;
  drawn.height = 4;
  return drawn;
};
const keyOf = (face: HTMLElement) => face.dataset.captureKey!;
/** The faces drawn so far, in the order they were. */
const drawn = () => raster.rasterizeFace.mock.calls.map(([face]) => keyOf(face as HTMLElement));
const mounted = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-capture-key]"), keyOf);
/** Lets promises, idle callbacks and the renders they cause run their course. */
const settle = (turns = 6) =>
  act(async () => {
    for (let turn = 0; turn < turns; turn += 1) await vi.advanceTimersByTimeAsync(1);
  });
const until = async (done: () => boolean) => {
  for (let tries = 0; tries < 200 && !done(); tries += 1) await settle(1);
  expect(done()).toBe(true);
};

function openFarm(
  opening: readonly string[],
  wrapper?: (props: { children: ReactNode }) => ReactNode,
) {
  const onReady = vi.fn();
  const onProgress = vi.fn();
  const { CaptureFarm } = store;
  const view = render(
    <CaptureFarm displayWidth={640} opening={opening} onReady={onReady} onProgress={onProgress} />,
    { wrapper },
  );
  return { ...view, onReady, onProgress };
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  store = await import("@/book3d/pageTextures");
  raster.rasterizeFace.mockReset().mockImplementation(async () => canvas());
  raster.rasterizeWithHtmlToImage.mockReset().mockImplementation(async () => canvas());
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
    setTimeout(() => frame(0), 0);
    return 0;
  });
  vi.stubGlobal("requestIdleCallback", (idle: () => void) => {
    setTimeout(idle, 0);
    return 0;
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => ({ fillRect: () => undefined }) as unknown as CanvasRenderingContext2D,
  );
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
});

afterEach(() => {
  raster.pictures = [];
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("capturing the faces the book opens on", () => {
  it("mounts and draws those, and nothing else", async () => {
    const { onReady, onProgress } = openFarm(["6:verso", "6:recto"]);
    await until(() => onReady.mock.calls.length > 0);
    await settle();

    expect(mounted()).toEqual(["6:verso", "6:recto"]);
    expect(drawn().sort()).toEqual(["6:recto", "6:verso"]);
    expect(store.pageTexturesReady(["6:verso", "6:recto"])).toBe(true);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onProgress.mock.calls.map(([progress]) => progress)).toEqual([
      { loaded: 0, total: 2 },
      { loaded: 1, total: 2 },
      { loaded: 2, total: 2 },
    ]);
  });

  it("waits for the pictures that show, and sends for the ones below the page after", async () => {
    raster.pictures = ["/shown.webp", "/below.webp"];
    // jsdom lays nothing out and does not know the property.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const below = this.getAttribute("src") === "/below.webp";
      return this.localName === "img"
        ? new DOMRect(20, below ? 900 : 700, 160, 240)
        : new DOMRect(0, 0, 640, 853);
    });
    const known = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "loading");
    Object.defineProperty(HTMLImageElement.prototype, "loading", {
      configurable: true,
      get(this: Element) {
        return this.getAttribute("loading") ?? "eager";
      },
      set(this: Element, value: string) {
        this.setAttribute("loading", value);
      },
    });
    try {
      const { onReady } = openFarm(["7:verso"]);
      await until(() => document.querySelector("img[src='/shown.webp'][loading='eager']") !== null);
      const [shown, below] = raster.pictures.map(
        (src) => document.querySelector<HTMLImageElement>(`img[src='${src}']`)!,
      );
      await settle();
      expect(below!.loading).toBe("lazy");
      expect(drawn()).toEqual([]);

      act(() => void shown!.dispatchEvent(new Event("load")));
      await until(() => onReady.mock.calls.length > 0);
      expect(drawn()).toEqual(["7:verso"]);
      expect(below!.loading).toBe("eager");
    } finally {
      if (known) Object.defineProperty(HTMLImageElement.prototype, "loading", known);
      else Reflect.deleteProperty(HTMLImageElement.prototype, "loading");
    }
  });

  it("does so once under StrictMode, which mounts the farm twice", async () => {
    const { onReady } = openFarm(["0:recto"], StrictMode);
    await until(() => onReady.mock.calls.length > 0);
    await settle();
    expect(mounted()).toEqual(["0:recto"]);
    expect(drawn()).toEqual(["0:recto"]);
  });

  it("is ready at once when the book comes back to pages it already has", async () => {
    const first = openFarm(["3:verso", "3:recto"]);
    await until(() => first.onReady.mock.calls.length > 0);
    first.unmount();
    expect(mounted()).toEqual([]);

    const second = openFarm(["3:verso", "3:recto"]);
    await until(() => second.onReady.mock.calls.length > 0);
    expect(drawn()).toHaveLength(2);
    expect(mounted()).toEqual([]);
  });
});

describe("when the book leaves the page mid-capture", () => {
  it("keeps nothing it drew of a face that had lost its styles", async () => {
    const held = deferred<HTMLCanvasElement>();
    raster.rasterizeFace.mockImplementationOnce(() => held.promise);
    const { onReady, unmount } = openFarm(["0:recto"]);
    await until(() => drawn().length === 1);
    unmount();
    held.resolve(canvas());
    await settle();
    expect(store.getPageCanvas("0:recto")).toBeNull();
    expect(onReady).not.toHaveBeenCalled();
  });

  it.each(["resolves", "fails"])("and is back before it %s, draws the new copy", async (how) => {
    let answer!: () => void;
    raster.rasterizeFace.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          answer = () => (how === "fails" ? reject(new Error("unstyled")) : resolve(canvas()));
        }),
    );
    const { unmount } = openFarm(["0:recto"]);
    await until(() => drawn().length === 1);
    unmount();
    const { onReady } = openFarm(["0:recto"]);
    const page = canvas();
    raster.rasterizeFace.mockImplementation(async () => page);
    raster.rasterizeWithHtmlToImage.mockRejectedValue(new Error("unstyled too"));
    answer();
    await until(() => onReady.mock.calls.length > 0);
    expect(store.getPageCanvas("0:recto")).toBe(page);
    expect(drawn()).toHaveLength(2);
  });
});

describe("capturing the rest at rest", () => {
  it("goes one face at a time, nearest to the open spread first", async () => {
    let atOnce = 0;
    let most = 0;
    raster.rasterizeFace.mockImplementation(async () => {
      most = Math.max(most, (atOnce += 1));
      await new Promise((resolve) => setTimeout(resolve, 0));
      atOnce -= 1;
      return canvas();
    });
    store.prefetchAround(3);
    const { onReady } = openFarm(["3:verso", "3:recto"]);
    await until(() => onReady.mock.calls.length > 0);
    most = 0;
    act(() => store.allowTextureWarming(true));
    await until(() => store.pageTexturesReady(ALL_PAGE_KEYS));

    expect(drawn().slice(2)).toEqual(facesByDistance(3).slice(2));
    expect(most).toBe(1);
  });

  it("draws only what the next turn can show for a reader who saves data", async () => {
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
    try {
      store.prefetchAround(3);
      openFarm(["3:verso", "3:recto"]);
      act(() => store.allowTextureWarming(true));
      const near = facesByDistance(3).filter((face) => /^[234]:/.test(face));
      await until(() => drawn().length === near.length);
      await settle(60);
      expect([...drawn()].sort()).toEqual([...near].sort());
    } finally {
      Reflect.deleteProperty(navigator, "connection");
    }
  });

  it("mounts one page a moment, and has the next two waiting", async () => {
    store.prefetchAround(3);
    const { onReady } = openFarm(["3:verso", "3:recto"]);
    await until(() => onReady.mock.calls.length > 0);

    const atEachMoment = [mounted().length];
    vi.stubGlobal("requestIdleCallback", (idle: () => void) => {
      setTimeout(() => {
        atEachMoment.push(mounted().length);
        idle();
      }, 0);
      return 0;
    });
    const waiting: number[] = [];
    raster.rasterizeFace.mockImplementation(async () => {
      waiting.push(mounted().length - drawn().length);
      return canvas();
    });
    act(() => store.allowTextureWarming(true));
    await until(() => store.pageTexturesReady(ALL_PAGE_KEYS));

    const joined = atEachMoment.slice(1).map((now, i) => now - atEachMoment[i]!);
    expect(Math.max(...joined)).toBe(1);
    expect(waiting.slice(0, -2).every((faces) => faces === 2)).toBe(true);
    expect(waiting.slice(-2)).toEqual([1, 0]);
  });

  it.each([
    ["before", 0],
    ["after", 1],
  ])("lets paper move %s picking a page, then goes by where the reader is", async (_, later) => {
    store.prefetchAround(0);
    openFarm(["0:recto"]);
    act(() => store.allowTextureWarming(true));
    await until(() => drawn().length >= 4);
    await settle(later);

    act(() => store.allowTextureWarming(false));
    await settle();
    const paused = drawn().length;
    await settle(12);
    expect(drawn()).toHaveLength(paused);

    store.prefetchAround(9);
    act(() => store.allowTextureWarming(true));
    await until(() => drawn().length > paused);
    expect(drawn()[paused]).toBe("9:verso");
  });

  it("waits out a book the pointer is moving", async () => {
    store.prefetchAround(0);
    openFarm(["0:recto"]);
    await until(() => store.pageTexturesReady(["0:recto"]));
    store.deferTextureWarming();
    act(() => store.allowTextureWarming(true));
    await act(() => vi.advanceTimersByTimeAsync(790));
    expect(drawn()).toEqual(["0:recto"]);
    await settle(30);
    expect(drawn().length).toBeGreaterThan(1);
  });

  it("lets go of pages once others are wanted instead", async () => {
    openFarm(["0:recto"]);
    await until(() => store.pageTexturesReady(["0:recto"]));
    const held = [deferred<HTMLCanvasElement>(), deferred<HTMLCanvasElement>()];
    raster.rasterizeFace
      .mockImplementationOnce(() => held[0]!.promise)
      .mockImplementationOnce(() => held[1]!.promise);
    const answers: boolean[] = [];
    const ask = (keys: string[]) =>
      act(async () => {
        void store.requestPageTextures(keys).then((ready) => answers.push(ready));
      });
    await ask(["1:verso", "1:recto", "2:verso", "2:recto"]);
    await until(() => drawn().length === 3);
    await ask(["9:verso"]);
    // Whoever asked first is told at once, not when what was begun is done.
    expect(answers[0]).toBe(false);
    await until(() => answers.length === 2);
    expect(answers).toEqual([false, true]);
    expect(store.pageTexturesReady(["1:verso"])).toBe(false);
    held.forEach(({ resolve }) => resolve(canvas()));
    // It is still kept.
    await until(() => store.pageTexturesReady(["1:verso", "1:recto"]));
    expect(drawn().slice(1)).toEqual(["1:verso", "1:recto", "9:verso"]);
  });

  it("lets a page that is wanted now go ahead of the queue", async () => {
    store.prefetchAround(0);
    openFarm(["0:recto"]);
    await until(() => store.pageTexturesReady(["0:recto"]));
    const held = deferred<HTMLCanvasElement>();
    raster.rasterizeFace.mockImplementationOnce(() => held.promise);
    act(() => store.allowTextureWarming(true));
    await until(() => drawn().length === 2);

    let landed = false;
    act(() => {
      void store.requestPageTextures(["9:verso", "9:recto"]).then((ready) => {
        landed = ready;
      });
    });
    await until(() => landed);
    expect(drawn().slice(2)).toEqual(["9:verso", "9:recto"]);
    held.resolve(canvas());
  });

  it("gives up quietly when the book leaves the page", async () => {
    const held = deferred<HTMLCanvasElement>();
    openFarm(["0:recto"]);
    await until(() => store.pageTexturesReady(["0:recto"]));
    // Two are drawn at a time, so the third is still waiting its turn.
    raster.rasterizeFace
      .mockImplementationOnce(() => held.promise)
      .mockImplementationOnce(() => held.promise);
    let answer: boolean | null = null;
    act(() => {
      void store.requestPageTextures(["4:verso", "4:recto", "5:verso"]).then((ready) => {
        answer = ready;
      });
    });
    await until(() => drawn().length === 3);
    cleanup();
    held.resolve(canvas());
    await until(() => answer !== null);
    expect(answer).toBe(false);
    expect(mounted()).toEqual([]);
  });
});

/* A connection that drops for a moment must not leave a mark on the book. */
describe("a page that does not come out whole", () => {
  const online = () => act(() => void window.dispatchEvent(new Event("online")));
  const timesDrawn = (key: string) => drawn().filter((face) => face === key).length;
  /** The page is drawn, but without a picture or a font. */
  const withGaps = async (_face: HTMLElement, options: { onMissing?: () => void }) => {
    options.onMissing?.();
    return canvas();
  };
  /** Opens on the cover, then lets the background work with the line cut. */
  const dropTheLine = async (raster_: typeof withGaps | (() => Promise<never>)) => {
    store.prefetchAround(0);
    openFarm(["0:recto"]);
    await until(() => store.pageTexturesReady(["0:recto"]));
    raster.rasterizeFace.mockImplementation(raster_);
    raster.rasterizeWithHtmlToImage.mockRejectedValue(new Error("offline"));
    act(() => store.allowTextureWarming(true));
    await until(() => drawn().length === 2);
    await settle(20);
  };

  it("is shown as it is, and drawn again once the line is back", async () => {
    await dropTheLine(withGaps);
    // It waits for the line, rather than running every other page through it.
    expect(drawn()).toEqual(["0:recto", "1:verso"]);
    const flawed = store.getPageCanvas("1:verso")!;
    expect(flawed).not.toBeNull();

    const retired: HTMLCanvasElement[] = [];
    store.onPageCanvasRetired((picture) => retired.push(picture));
    raster.rasterizeFace.mockImplementation(async () => canvas());
    await online();
    await until(() => timesDrawn("1:verso") === 2 && store.pageTexturesReady(ALL_PAGE_KEYS));
    store.onPageCanvasRetired(() => {});
    // Pages never drawn at all go first.
    expect(drawn().at(-1)).toBe("1:verso");
    expect(drawn()).toHaveLength(ALL_PAGE_KEYS.length + 1);
    expect(store.getPageCanvas("1:verso")).not.toBe(flawed);
    expect(retired).toEqual([flawed]);
  });

  it("leaves no white paper behind when it could not be drawn at all", async () => {
    await dropTheLine(async () => {
      throw new Error("offline");
    });
    expect(store.getPageCanvas("1:verso")).toBeNull();
    const page = canvas();
    raster.rasterizeFace.mockImplementation(async (face: HTMLElement) =>
      keyOf(face) === "1:verso" ? page : canvas(),
    );
    await online();
    await until(() => store.pageTexturesReady(ALL_PAGE_KEYS));
    expect(store.getPageCanvas("1:verso")).toBe(page);
  });

  it("is given up after three tries, and every other page still comes", async () => {
    raster.rasterizeFace.mockImplementation((face: HTMLElement, options: { onMissing?: () => void }) =>
      keyOf(face) === "2:recto" ? withGaps(face, options) : Promise.resolve(canvas()),
    );
    store.prefetchAround(0);
    openFarm(["0:recto"]);
    act(() => store.allowTextureWarming(true));
    for (let round = 0; round < 6; round += 1) {
      await settle(40);
      await online();
    }
    expect(store.pageTexturesReady(ALL_PAGE_KEYS)).toBe(true);
    expect(timesDrawn("2:recto")).toBe(3);
    expect(drawn()).toHaveLength(ALL_PAGE_KEYS.length + 2);
  });

  it("still opens the book, and is put right behind it", async () => {
    raster.rasterizeFace.mockImplementationOnce(withGaps);
    store.prefetchAround(0);
    const { onReady } = openFarm(["0:recto"]);
    await until(() => onReady.mock.calls.length > 0);
    const flawed = store.getPageCanvas("0:recto");
    act(() => store.allowTextureWarming(true));
    await until(() => timesDrawn("0:recto") === 2);
    expect(store.getPageCanvas("0:recto")).not.toBe(flawed);
  });

  it("is finished ahead of the rest as soon as what it lacked arrives", async () => {
    const file = deferred<string>();
    raster.rasterizeFace.mockImplementationOnce(
      async (_face: HTMLElement, options: { onMissing?: (file: Promise<string>) => void }) => {
        options.onMissing?.(file.promise);
        return canvas();
      },
    );
    store.prefetchAround(0);
    const { onReady } = openFarm(["0:recto"]);
    await until(() => onReady.mock.calls.length > 0);
    const flawed = store.getPageCanvas("0:recto");
    act(() => store.allowTextureWarming(true));
    await until(() => drawn().length === 3);
    expect(timesDrawn("0:recto")).toBe(1);

    file.resolve("data:,");
    await until(() => timesDrawn("0:recto") === 2);
    await settle();
    expect(store.getPageCanvas("0:recto")).not.toBe(flawed);
    expect(store.pageTexturesReady(ALL_PAGE_KEYS)).toBe(false);
  });

  it("is left alone when what it lacked never arrives", async () => {
    let giveUp = () => {};
    const file = new Promise<string>((_, reject) => {
      giveUp = () => reject(new Error("stalled"));
    });
    raster.rasterizeFace.mockImplementation(
      async (face: HTMLElement, options: { onMissing?: (file: Promise<string>) => void }) => {
        if (keyOf(face) === "2:recto") options.onMissing?.(file);
        return canvas();
      },
    );
    store.prefetchAround(0);
    openFarm(["0:recto"]);
    act(() => store.allowTextureWarming(true));
    for (let round = 0; round < 6; round += 1) {
      await settle(40);
      await online();
    }
    giveUp();
    await settle(40);
    expect(timesDrawn("2:recto")).toBe(3);
  });

  it("opens the book although a recapture it came back in the middle of fails", async () => {
    const { onReady, unmount } = openFarm(["7:verso", "7:recto"]);
    await until(() => onReady.mock.calls.length > 0);
    const held = deferred<HTMLCanvasElement>();
    raster.rasterizeFace.mockImplementation(() => held.promise);
    act(() => void store.refreshSpreadTextures(7));
    await until(() => drawn().length === 4);

    // Away and back before it lands, with nothing kept of what it was to replace.
    unmount();
    raster.rasterizeFace.mockRejectedValue(new Error("unreadable"));
    raster.rasterizeWithHtmlToImage.mockRejectedValue(new Error("unreadable too"));
    store.forgetSpreadTextures([7]);
    const back = openFarm(["7:verso", "7:recto"]);
    held.resolve(canvas());
    await until(() => back.onReady.mock.calls.length > 0);
    expect(store.pageTexturesReady(["7:verso", "7:recto"])).toBe(true);
  });
});

describe("when the short way fails", () => {
  it("draws the page with html-to-image instead", async () => {
    raster.rasterizeFace.mockRejectedValue(new Error("unreadable"));
    const page = canvas();
    raster.rasterizeWithHtmlToImage.mockResolvedValue(page);
    const { onReady } = openFarm(["0:recto"]);
    await until(() => onReady.mock.calls.length > 0);
    expect(raster.rasterizeWithHtmlToImage).toHaveBeenCalledTimes(1);
    expect(store.getPageCanvas("0:recto")).toBe(page);
  });

  it("still opens the book, on white paper, when both do", async () => {
    raster.rasterizeFace.mockRejectedValue(new Error("unreadable"));
    raster.rasterizeWithHtmlToImage.mockRejectedValue(new Error("unreadable too"));
    const { onReady } = openFarm(["0:recto"]);
    await until(() => onReady.mock.calls.length > 0);
    expect(store.pageTexturesReady(["0:recto"])).toBe(true);
  });
});

describe("when the pages are shown at another size", () => {
  /** The pixel ratios the faces were drawn at since the last look. */
  const ratios = () => {
    const calls = raster.rasterizeFace.mock.calls.map(
      ([, options]) => (options as { pixelRatio: number }).pixelRatio,
    );
    raster.rasterizeFace.mockClear();
    return calls;
  };
  /** Every page drawn, and the reader on the second spread. */
  const openWhole = async () => {
    store.prefetchAround(2);
    const view = openFarm(["2:verso", "2:recto"]);
    act(() => store.allowTextureWarming(true));
    await until(() => store.pageTexturesReady(ALL_PAGE_KEYS));
    await settle(20);
    expect(ratios()).toEqual(ALL_PAGE_KEYS.map(() => 1));
    const { CaptureFarm } = store;
    const opening: string[] = [];
    const show = (width: number) =>
      view.rerender(<CaptureFarm displayWidth={width} opening={opening} />);
    show(640);
    return { ...view, show };
  };
  const rested = () => act(() => vi.advanceTimersByTimeAsync(3_000));

  it("draws them again for a larger window, once it holds still, nearest first", async () => {
    const { show } = await openWhole();
    const small = store.getPageCanvas("2:verso");
    show(800);
    await act(() => vi.advanceTimersByTimeAsync(500));
    show(960);
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(ratios()).toEqual([]);
    // Until then the paper keeps what it has.
    expect(store.getPageCanvas("2:verso")).toBe(small);

    await act(() => vi.advanceTimersByTimeAsync(400));
    await until(() => drawn().length === ALL_PAGE_KEYS.length);
    await rested();
    expect(drawn()).toEqual(facesByDistance(2));
    expect(ratios()).toEqual(ALL_PAGE_KEYS.map(() => 1.5));
    expect(store.getPageCanvas("2:verso")).not.toBe(small);
  });

  it("leaves them alone for a few pixels", async () => {
    const { show } = await openWhole();
    show(643);
    await rested();
    expect(ratios()).toEqual([]);
  });

  it("waits for the book to rest", async () => {
    const { show } = await openWhole();
    act(() => store.allowTextureWarming(false));
    show(960);
    await rested();
    expect(ratios()).toEqual([]);
    act(() => store.allowTextureWarming(true));
    await rested();
    expect(ratios()).toEqual(ALL_PAGE_KEYS.map(() => 1.5));
  });

  it("draws them again on a sharper display, and stops looking when the book leaves", async () => {
    const queries = new Map<string, Set<() => void>>();
    vi.stubGlobal("matchMedia", (media: string) => {
      const listeners = queries.get(media) ?? new Set();
      queries.set(media, listeners);
      return {
        matches: false,
        media,
        addEventListener: (_: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
      };
    });
    const move = (ratio: number) => {
      const left = [...(queries.get(`(resolution: ${window.devicePixelRatio}dppx)`) ?? [])];
      vi.stubGlobal("devicePixelRatio", ratio);
      act(() => left.forEach((listener) => listener()));
    };
    const { unmount } = await openWhole();
    move(2);
    await rested();
    expect(ratios()).toEqual(ALL_PAGE_KEYS.map(() => 2));
    move(1);
    await rested();
    expect(ratios()).toEqual(ALL_PAGE_KEYS.map(() => 1));

    unmount();
    expect([...queries.values()].every((listeners) => listeners.size === 0)).toBe(true);
  });
});
