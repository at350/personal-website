import { afterEach, describe, expect, it, vi } from "vitest";
import gsap from "gsap";
import { SplitText } from "gsap/SplitText";
import {
  playCoverEntrance,
  quintInOut,
  riseAt,
  splitLetters,
} from "@/lib/coverEntrance";

gsap.registerPlugin(SplitText);

const MASTHEAD =
  `<h1><span class="cover2__word-mask"><span class="cover2__word">ALAN</span></span> ` +
  `<span class="cover2__word-mask"><span class="cover2__word">TAI` +
  `<span class="editorial-terminal" style="display: inline-block;" aria-hidden="true"></span>` +
  `</span></span></h1><div class="cover2__rule" aria-hidden="true"></div>`;

function cover() {
  const root = document.createElement("div");
  root.innerHTML = MASTHEAD;
  document.body.replaceChildren(root);
  return root;
}

/** "translate(0%, 81.1532%) translate3d(…)" → 81.1532; no translate% → 0. */
const percentOf = (transform: string) =>
  Number(/translate\(0%, ([\d.e-]+)%\)/.exec(transform)?.[1] ?? 0);
const scaleOf = (transform: string) =>
  Number(/scale\(([\d.e-]+), 1\)/.exec(transform)?.[1] ?? 1);

afterEach(() => document.body.replaceChildren());

describe("cover entrance", () => {
  it("wraps the letters in the markup SplitText made, and gives them back", () => {
    const theirs = cover();
    const split = new SplitText(theirs.querySelectorAll(".cover2__word"), {
      type: "chars",
      ignore: ".editorial-terminal",
    });
    // The one difference: SplitText labels a plain span, which ARIA forbids,
    // so ours is given a role that may carry the label.
    theirs
      .querySelectorAll(".cover2__word")
      .forEach((word) => word.setAttribute("role", "img"));
    const expected = theirs.innerHTML;
    split.revert();

    const ours = cover();
    const words = Array.from(
      ours.querySelectorAll<HTMLElement>(".cover2__word"),
      splitLetters,
    );
    expect(ours.innerHTML).toBe(expected);
    words.forEach((word) => word.restore());
    expect(ours.innerHTML).toBe(MASTHEAD);
  });

  it("draws GSAP's curves", () => {
    const root = cover();
    const letters = Array.from(root.querySelectorAll<HTMLElement>(".cover2__word"));
    const rule = root.querySelector<HTMLElement>(".cover2__rule")!;
    const rise = gsap.from(letters[0]!, {
      yPercent: 108,
      duration: 0.9,
      ease: "power4.out",
      paused: true,
    });
    const draw = gsap.from(rule, {
      scaleX: 0,
      duration: 1.1,
      ease: "power4.inOut",
      paused: true,
    });
    for (let step = 1; step < 100; step += 1) {
      const p = step / 100;
      rise.progress(p);
      draw.progress(p);
      expect(riseAt(p)).toBeCloseTo(percentOf(letters[0]!.style.transform), 3);
      expect(quintInOut(p)).toBeCloseTo(scaleOf(rule.style.transform), 3);
    }
  });

  it("keeps GSAP's delays, durations, and stagger, and restores the markup", () => {
    const calls: { target: Element; options: KeyframeAnimationOptions }[] = [];
    const animations: { onfinish: (() => void) | null; cancel: () => void }[] = [];
    vi.stubGlobal("Animation", class {});
    Element.prototype.animate = function animate(_frames, options) {
      const animation = { onfinish: null, cancel: vi.fn() };
      calls.push({ target: this, options: options as KeyframeAnimationOptions });
      animations.push(animation);
      return animation as unknown as Animation;
    };
    const root = cover();
    const stop = playCoverEntrance(root);
    expect(calls.map(({ target }) => target.textContent)).toEqual([..."ALANTAI", ""]);
    expect(calls.map(({ options }) => [options.delay, options.duration])).toEqual([
      ...Array.from({ length: 7 }, (_, i) => [150 + i * 45, 900]),
      [500, 1100],
    ]);
    animations[6]!.onfinish!();
    expect(root.innerHTML).toBe(MASTHEAD);
    stop();
    expect(root.innerHTML).toBe(MASTHEAD);
    animations.forEach(({ cancel }) => expect(cancel).toHaveBeenCalledOnce());
  });
});
