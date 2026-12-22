/* One short journey per hazard of opening the book before every page is
   captured. Each states what the visitor should get (helpers/earlyBook.tsx). */
import { fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { KEYS, key, openBook, print, tap, type Book } from "./helpers/earlyBook";

vi.setConfig({ testTimeout: 40_000 });

const ready = async (book: Book, limit = 1500) => {
  const frames = await book.until(() => book.open() && !book.busy(), limit);
  expect(frames, "the book never opened").toBeGreaterThanOrEqual(0);
  return frames;
};
const hover = (book: Book, over: boolean) =>
  fireEvent.pointerMove(book.stage(), {
    clientX: over ? 720 : 5,
    clientY: over ? 450 : 5,
  });
const shots = (book: Book) =>
  [...KEYS].flatMap((name) => {
    const shot = book.pictureOf(name)?.shot;
    return shot ? [shot] : [];
  });
const never = () => new Promise<HTMLCanvasElement>(() => {});
const edge = (book: Book, side: "fore" | "back") =>
  book.view.container.querySelector(`.bstage__edge--${side}`)!;

describe("the gate", () => {
  it("opens on its own pages and stays open through a resize", async () => {
    const book = await openBook({ opening: 0, latency: () => 6 });
    await ready(book);
    expect(book.have().length).toBeLessThan(20);
    for (const width of [1100, 1700, 1440]) {
      await book.act(() => {
        window.innerWidth = width;
        fireEvent(window, new Event("resize"));
      });
      await book.pass(4);
      expect(book.open()).toBe(true);
    }
  });

  it("opens again after the visitor leaves mid-capture and comes back", async () => {
    for (const [frames, away] of [1, 3, 6, 9].flatMap((n) => [
      [n, 2],
      [n, 60],
    ])) {
      const book = await openBook({ opening: 0, latency: () => 6 });
      await book.pass(frames!);
      await book.act(() => book.host().setPresent(false));
      await book.pass(away!);
      await book.act(() => book.host().setPresent(true));
      await ready(book);
      book.view.unmount();
      vi.resetModules();
    }
  });

  it("opens under StrictMode, taking each page once", async () => {
    const book = await openBook({ opening: 0, strict: true, latency: () => 3 });
    await ready(book);
    await book.until(() => book.have().length === 20);
    expect(book.have().length).toBe(20);
    const taken = book.captures.map((entry) => entry.key);
    expect(taken.length).toBe(new Set(taken).size);
  });

  it("opens although a capture never answers", async () => {
    let first = true;
    const book = await openBook({
      opening: 0,
      latency: () => 3,
      script: (name) => {
        if (name !== "0:recto" || !first) return null;
        first = false;
        return never();
      },
    });
    await ready(book, 2600); // some forty seconds
  });
});

describe("going somewhere before its pages exist", () => {
  it("sends a route chosen under the loader there once, with every page", async () => {
    const book = await openBook({ opening: 0, latency: () => 8 });
    await book.pass(2);
    await book.act(() => book.host().setTarget(6));
    expect(await book.until(() => book.current() === 6 && !book.busy())).toBeGreaterThan(0);
    expect(book.problems).toEqual([]);
    expect(book.settled.at(-1)).toBe(6);
  });

  it("goes on End even if the last page lands before React has seen the wait", async () => {
    const book = await openBook({
      opening: 0,
      script: (name, shot) =>
        name === "0:recto" ? null : Promise.resolve(print(shot)),
    });
    await ready(book);
    await book.act(() => book.host().setTarget(3));
    expect(await book.until(() => book.current() === 3 && !book.busy(), 300)).toBeGreaterThan(0);
  });

  it("follows a change of mind without finishing the first journey's pages", async () => {
    const book = await openBook({ opening: 0, latency: () => 30 });
    await ready(book);
    await book.act(() => key("End"));
    await book.pass(4);
    await book.act(() => book.host().setTarget(1));
    const frames = await book.until(() => book.current() === 1 && !book.busy(), 900);
    expect(frames).toBeGreaterThan(0);
    expect(frames).toBeLessThan(110); // two pages at 30 frames, one flight, slack
  });

  it("turns as many pages as were tapped", async () => {
    const book = await openBook({ opening: 0, latency: () => 10 });
    await ready(book);
    for (let i = 0; i < 3; i += 1) await book.act(() => tap(book, "Next spread"));
    expect(await book.until(() => book.current() === 3 && !book.busy(), 900)).toBeGreaterThan(0);
    await book.pass(60);
    expect(book.current()).toBe(3);
    expect(book.problems).toEqual([]);
  });

  it("lifts the paper under a waiting hand", async () => {
    const book = await openBook({ opening: 0, latency: () => 12 });
    await ready(book);
    await book.act(() =>
      fireEvent.pointerDown(edge(book, "fore"), {
        button: 0,
        pointerId: 7,
        pointerType: "mouse",
        clientX: 1300,
        clientY: 400,
      }),
    );
    expect(
      await book.until(() => book.scene()!.motion.dragging, 300),
    ).toBeGreaterThanOrEqual(0);
    await book.act(() => fireEvent.pointerUp(window, { pointerId: 7 }));
    await ready(book);
    expect(book.problems).toEqual([]);
  });

  it.each(["End", "a route"])("goes to %s instead of lifting the page a hand is waiting on", async (how) => {
    const book = await openBook({ opening: 0, latency: () => 12 });
    await ready(book);
    await book.act(() =>
      fireEvent.pointerDown(edge(book, "fore"), {
        button: 0,
        pointerId: 7,
        pointerType: "mouse",
        clientX: 1300,
        clientY: 400,
      }),
    );
    await book.pass(2);
    await book.act(() => {
      if (how === "End") key("End");
      else book.host().setTarget(10);
    });
    let lifted = false;
    expect(
      await book.until(() => {
        lifted ||= book.scene()!.motion.dragging;
        return book.current() === 10 && !book.busy();
      }, 900),
    ).toBeGreaterThan(0);
    expect(lifted).toBe(false);
    await book.act(() => fireEvent.pointerUp(window, { pointerId: 7 }));
    await book.pass(2);

    // The next turn is a flight of its own, not the end of a pull.
    expect((book.scene()!.motion as unknown as { releasedDrag: boolean }).releasedDrag).toBe(false);
    expect(book.stage().className).not.toContain("bstage--dragging");
    expect(book.problems).toEqual([]);
  });

  it.each(["ignite", "drift"])("gives the book back at once when %s is called off", async (mode) => {
    const book = await openBook({ opening: 0, latency: () => 200 });
    expect(await book.until(() => !book.busy(), 900)).toBeGreaterThan(0);
    await book.act(() => book.host().setMode(mode));
    await book.pass(10);
    expect(book.busy()).toBe(true);
    // Its pages are still being drawn, but nobody waits for them now.
    await book.act(() => book.host().setMode("read"));
    const freed = await book.until(() => !book.busy(), 30);
    expect(freed).toBeGreaterThanOrEqual(0);
    expect(freed).toBeLessThan(3);
    await book.act(() => {
      fireEvent.keyDown(window, { key: "ArrowRight" });
      fireEvent.keyUp(window, { key: "ArrowRight" });
    });
    expect(await book.until(() => book.current() === 1 && !book.busy(), 900)).toBeGreaterThan(0);
    expect(book.problems).toEqual([]);
  });

  it.each(["ignite", "drift"])("starts %s only with every page it shows", async (mode) => {
    const book = await openBook({ opening: 0, mode, latency: () => 8 });
    const on = () => Boolean(book.scene()?.ignite?.active || book.scene()?.drift?.active);
    expect(await book.until(on, 900)).toBeGreaterThan(0);
    await book.pass(30);
    expect(book.problems).toEqual([]);
  });

  it("turns although one of the pages it needs never answers", async () => {
    let first = true;
    const book = await openBook({
      opening: 0,
      latency: () => 3,
      script: (name) => {
        if (name !== "1:verso" || !first) return null;
        first = false;
        return never();
      },
    });
    await ready(book);
    await book.act(() => tap(book, "Next spread"));
    expect(await book.until(() => book.current() === 1 && !book.busy(), 2600)).toBeGreaterThan(0);
  });
});

describe("the background", () => {
  it("captures the rest without marking the book busy", async () => {
    const book = await openBook({ opening: 0, latency: () => 3 });
    await ready(book);
    let busy = 0;
    await book.until(() => {
      if (book.busy()) busy += 1;
      return book.have().length === 20;
    });
    expect(book.have().length).toBe(20);
    expect(busy).toBe(0);
  });

  it("takes nothing while the book is tilting or flattening", async () => {
    const book = await openBook({ opening: 0, latency: () => 3 });
    await ready(book);
    for (let i = 0; i < 12; i += 1) {
      await book.act(() => hover(book, i % 2 === 0));
      await book.pass(9);
    }
    const during = book.captures.filter((entry) => entry.moving || entry.posing);
    expect(during.map((entry) => `${entry.key}@${entry.frame}`)).toEqual([]);
  });

  it("takes nothing while the tilted book follows the pointer", async () => {
    const book = await openBook({ opening: 0, latency: () => 3 });
    await ready(book);
    await book.pass(30); // the tilt has settled
    const follow = async (frames: number) => {
      for (let i = 0; i < frames; i += 1) {
        await book.act(() =>
          fireEvent.pointerMove(book.stage(), { clientX: 5 + (i % 40), clientY: 5 }),
        );
        await book.pass(1);
      }
    };
    await follow(6); // whatever was under way ends
    const before = book.captures.length;
    await follow(60);
    expect(book.captures.length - before).toBe(0);
    await book.until(() => book.have().length === 20);
    expect(book.have().length).toBe(20);
  });

  it("still gets done under a restless hand on the live page", async () => {
    const book = await openBook({ opening: 0, latency: () => 3 });
    await ready(book);
    for (let i = 0; i < 700 && book.have().length < 20; i += 1) {
      await book.act(() =>
        fireEvent.pointerMove(book.stage(), { clientX: 700 + (i % 40), clientY: 450 }),
      );
      await book.pass(1);
    }
    expect(book.have().length).toBe(20);
  });
});

describe("pages whose textures have fallen behind", () => {
  it("keeps nothing rasterized after the book left the page", async () => {
    const kept: string[] = [];
    for (const frames of [1, 2, 3, 4, 5, 6, 8]) {
      const book = await openBook({ opening: 7, latency: () => 3 });
      await book.pass(frames);
      await book.act(() => book.host().setPresent(false));
      await book.pass(40);
      for (const shot of shots(book)) {
        if (!shot.connected) kept.push(`${shot.key}, left after ${frames} frames`);
      }
      book.view.unmount();
      vi.resetModules();
    }
    expect(kept).toEqual([]);
  });

  it.each([4, 6, 7, 8])(
    "comes back to spread %i without the loader when nothing changed",
    async (opening) => {
      const book = await openBook({ opening, latency: () => 6 });
      await ready(book);
      await book.until(() => book.have().length === 20);
      await book.act(() => book.host().setPresent(false));
      await book.pass(60);
      await book.act(() => book.host().setPresent(true));
      expect(book.loading()).toBe(false);
      expect(book.have().length).toBe(20);
    },
  );

  it("shows the wall where it stands after an article and Back", async () => {
    const book = await openBook({ opening: 7, latency: () => 2 });
    await ready(book);
    await book.act(() => hover(book, true));
    await book.pass(80); // flat, live, drifting
    await book.act(() => hover(book, false));
    await book.pass(60); // held, recaptured, tilted again
    expect(shots(book).find((shot) => shot.key === "7:recto")!.wall).toBeGreaterThan(0);
    await book.act(() => book.host().setPresent(false));
    await book.pass(5);
    await book.act(() => book.host().setPresent(true));
    await book.pass(60);
    expect(book.problems).toEqual([]);
  });

  it("shows the filter chosen just before leaving", async () => {
    const book = await openBook({ opening: 7, latency: () => 12 });
    await ready(book);
    await book.act(() => hover(book, true));
    await book.pass(60);
    await book.act(() => book.setFilter("film"));
    await book.pass(2);
    await book.act(() => book.host().setPresent(false));
    await book.pass(30);
    await book.act(() => book.host().setPresent(true));
    await book.pass(120);
    expect(book.problems).toEqual([]);
  });

  it("shows the filter chosen in the reader while the book was away", async () => {
    const book = await openBook({ opening: 7, latency: () => 3 });
    await ready(book);
    await book.act(() => book.host().setPresent(false));
    await book.act(() => book.setFilter("book"));
    await book.act(() => book.host().setPresent(true));
    await book.pass(120);
    expect(book.problems).toEqual([]);
  });

  it.each(["once", "always"])(
    "lets the reader turn on after a recapture fails %s",
    async (how) => {
      let failing = false;
      const book = await openBook({
        opening: 4,
        latency: () => 3,
        script: (name) =>
          failing && name.startsWith("4:") ? Promise.reject(new Error("raster")) : null,
      });
      await ready(book);
      await book.until(() => book.have().length === 20);
      await book.act(() => hover(book, true));
      await book.pass(40);
      failing = true;
      await book.act(() => book.toggleNote(4));
      await book.pass(60);
      failing = how === "always";
      await book.act(() => tap(book, "Next spread"));
      expect(
        await book.until(() => book.current() === 5 && !book.busy(), 900),
        "stuck on the page",
      ).toBeGreaterThan(0);
    },
  );
});
