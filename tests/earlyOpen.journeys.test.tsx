/* Random journeys through an early-opened book (helpers/earlyBook.tsx).
   Nothing here names the store's functions, so the same journeys run over any
   implementation of the early gate. A failure names its seed: rerun it alone
   with FIRST=<seed> SEEDS=1. SEEDS, STEPS, FAIL and HANG widen the search. */
import { fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LIBRARY, NOTES, dice, key, openBook, tap, type Book } from "./helpers/earlyBook";

/** Lets go. A browser follows with a click, which the stage expects: after a
    pull it swallows the next one. */
function letGo(book: Book, pointerId: number) {
  fireEvent.pointerUp(window, { pointerId });
  fireEvent.click(book.stage(), { detail: 1 });
}

/** Everything a hand can do, in a random order at a random pace. */
async function wander(book: Book, random: () => number, steps: number) {
  const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
  let drag: { pointerId: number; x: number } | null = null;
  let mode = "read";
  let held: string | null = null;
  let away = false;
  let dark = false;
  let over = false;
  let pointerId = 10;
  for (let step = 0; step < steps; step += 1) {
    const roll = random();
    let did = "";
    await book.act(() => {
      if (away) {
        did = "return";
        away = false;
        book.host().setPresent(true);
      } else if (drag && roll < 0.45) {
        if (random() < 0.5) {
          did = "drag on";
          fireEvent.pointerMove(window, {
            pointerId: drag.pointerId,
            clientX: drag.x + (random() - 0.5) * 900,
            clientY: 400,
          });
        } else {
          did = "drop";
          letGo(book, drag.pointerId);
          drag = null;
        }
      } else if (roll < 0.14) {
        did = pick(["Next spread", "Previous spread", "Next spread"]);
        tap(book, did);
      } else if (roll < 0.26) {
        if (held) {
          did = `${held} up`;
          key(held, true);
          held = null;
        } else {
          held = pick(["ArrowRight", "ArrowRight", "ArrowLeft"]);
          did = `${held} down`;
          key(held);
        }
      } else if (roll < 0.33) {
        did = pick(["Home", "End"]);
        key(did);
      } else if (roll < 0.41) {
        const to = pick([0, 1, 2, 3, 4, 6, 7, 8, 9, 10]);
        did = `route ${to}`;
        book.host().setTarget(to);
      } else if (roll < 0.53 && !drag) {
        const edge = pick(["fore", "fore", "back"]);
        did = `press ${edge}`;
        pointerId += 1;
        drag = { pointerId, x: edge === "fore" ? 1300 : 140 };
        fireEvent.pointerDown(
          book.view.container.querySelector(`.bstage__edge--${edge}`)!,
          { button: 0, pointerId, pointerType: "mouse", clientX: drag.x, clientY: 400 },
        );
      } else if (roll < 0.63) {
        over = random() < 0.6;
        did = over ? "hover" : "leave book";
        fireEvent.pointerMove(book.stage(), {
          clientX: over ? 720 : 5,
          clientY: over ? 450 : 5,
        });
      } else if (roll < 0.71) {
        mode = mode === "read" ? pick(["ignite", "drift"]) : "read";
        did = `mode ${mode}`;
        book.host().setMode(mode);
      } else if (roll < 0.79) {
        const spread = book.current();
        const overlay = book.view.container.querySelector<HTMLElement>(".bstage__spread");
        // Chips and notes answer to a pointer on the live page, nothing else.
        const live = over && Number(overlay?.style.opacity ?? 0) > 0.98;
        if (live && spread === LIBRARY) {
          const filter = pick(["all", "film", "book"]);
          did = `filter ${filter}`;
          book.setFilter(filter);
        } else if (live && spread !== null && NOTES[spread]) {
          did = "note";
          book.toggleNote(spread);
        }
      } else if (roll < 0.83) {
        window.innerWidth = pick([1440, 1100, 1700]);
        did = `resize ${window.innerWidth}`;
        fireEvent(window, new Event("resize"));
      } else if (roll < 0.87) {
        dark = !dark;
        did = dark ? "hide" : "show";
        book.hide(dark);
      } else if (roll < 0.9) {
        did = "leave page";
        if (drag) letGo(book, drag.pointerId);
        drag = null;
        away = true;
        over = false;
        book.host().setPresent(false);
      }
    });
    if (did) book.journal.push(did);
    const wait = random() < 0.3 ? 20 + Math.floor(random() * 60) : Math.floor(random() * 8);
    if (wait) book.journal.push(`${wait}f`);
    await book.pass(wait);
  }
  // Hands off, everything answers from here on.
  await book.act(() => {
    book.chance.fail = 0;
    book.chance.hang = 0;
    if (dark) book.hide(false);
    if (away) book.host().setPresent(true);
    if (drag) letGo(book, drag.pointerId);
    if (held) key(held, true);
    book.host().setMode("read");
  });
}

/** Quiet: open, nothing moving, nothing pending, for ten frames running. */
async function comesToRest(book: Book, limit = 9000) {
  let still = 0;
  for (let i = 0; i < limit; i += 1) {
    await book.pass(1);
    still = book.open() && !book.busy() ? still + 1 : 0;
    if (still >= 10) return true;
  }
  return false;
}

const SEEDS = Number(process.env.SEEDS ?? 16);
const FIRST = Number(process.env.FIRST ?? 1);
const STEPS = Number(process.env.STEPS ?? 45);
const FAIL = Number(process.env.FAIL ?? 0.02);
const HANG = Number(process.env.HANG ?? 0.01);

describe("random journeys through an early-opened book", () => {
  it.each(Array.from({ length: SEEDS }, (_, index) => FIRST + index))(
    "journey %i never shows an uncaptured face and always comes to rest",
    async (seed) => {
      const random = dice(seed);
      const opening = [0, 0, 0, 1, 2, 3, 4, 6, 7, 8, 9][Math.floor(random() * 11)]!;
      const book = await openBook({ opening, fail: FAIL, hang: HANG, random });
      await book.pass(Math.floor(random() * 40));
      await wander(book, random, STEPS);
      const rested = await comesToRest(book);
      const props = book.scene();
      const state = JSON.stringify({
        open: book.open(),
        busy: book.busy(),
        current: props?.current,
        sheet: props?.sheet,
        riffle: props?.riffle && [props.riffle.from, props.riffle.to],
        target: props?.motion.target,
        dragging: props?.motion.dragging,
        poseTarget: props?.motion.poseTarget,
        drift: props?.drift,
        ignite: props?.ignite?.active,
        have: book.have().length,
        settled: book.settled.slice(-3),
        captures: book.captures.slice(-6).map((entry) => entry.key),
      });
      const trail = `${state} opened at ${opening}: ${book.journal.join(", ")}`;
      expect(book.problems, trail).toEqual([]);
      expect(rested, `never came to rest. ${trail}`).toBe(true);

      // And the book still turns.
      const from = book.current()!;
      const name = from === 10 ? "Previous spread" : "Next spread";
      await book.act(() => tap(book, name));
      const turned = await book.until(() => book.current() !== from && !book.busy(), 900);
      expect(turned, `stuck on ${from}. ${trail}`).toBeGreaterThanOrEqual(0);
      expect(book.problems, trail).toEqual([]);
    },
    60_000,
  );
});
