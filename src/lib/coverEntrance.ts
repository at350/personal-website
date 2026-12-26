/* The cover's one entrance: the masthead's letters rise out of their masks,
   and the rule draws itself from the left. It used to be GSAP's; these are
   the same numbers on the browser's own animation engine, and
   tests/coverEntrance.test.ts holds them against GSAP's output. */

const RISE = { from: 108, duration: 900, delay: 150, stagger: 45 };
const DRAW = { duration: 1100, delay: 500 };
/** Samples per tween. Between two of them the browser interpolates linearly,
    at worst 0.02% of a letter's height away from the true curve. */
const SAMPLES = 120;

/** GSAP's power4.out and power4.inOut: quintic easing. */
export const quintOut = (p: number) => 1 - (1 - p) ** 5;
export const quintInOut = (p: number) =>
  p < 0.5 ? 16 * p ** 5 : 1 - 16 * (1 - p) ** 5;

export const riseAt = (p: number) => RISE.from * (1 - quintOut(p));

const sampled = (transform: (p: number) => string): Keyframe[] =>
  Array.from({ length: SAMPLES + 1 }, (_, i) => ({
    transform: transform(i / SAMPLES),
  }));

/** Wraps each letter in the box SplitText used, leaving the red terminal
    whole, and returns a way back to the original nodes. */
export function splitLetters(word: HTMLElement) {
  const original = Array.from(word.childNodes);
  const letters: HTMLElement[] = [];
  // While the word is in pieces it is read as one picture of itself: a plain
  // span may not carry a label, and screen readers are free to skip one.
  word.setAttribute("aria-label", word.textContent ?? "");
  word.setAttribute("role", "img");
  for (const node of original) {
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const boxes = Array.from(node.textContent ?? "", (letter) => {
      const box = document.createElement("div");
      box.setAttribute("aria-hidden", "true");
      box.style.position = "relative";
      box.style.display = "inline-block";
      box.textContent = letter;
      return box;
    });
    letters.push(...boxes);
    word.replaceChild(
      boxes.reduce((group, box) => {
        group.append(box);
        return group;
      }, document.createDocumentFragment()),
      node,
    );
  }
  return {
    letters,
    restore() {
      word.replaceChildren(...original);
      word.removeAttribute("role");
      word.removeAttribute("aria-label");
    },
  };
}

/** Plays the entrance on a mounted cover. Returns its cleanup. */
export function playCoverEntrance(cover: HTMLElement): () => void {
  // No Web Animations: the cover simply stands as printed.
  if (typeof cover.animate !== "function") return () => undefined;
  const words = Array.from(
    cover.querySelectorAll<HTMLElement>(".cover2__word"),
    splitLetters,
  );
  const letters = words.flatMap((word) => word.letters);
  const rise = sampled((p) => `translate(0%, ${riseAt(p)}%)`);
  const animations = letters.map((letter, index) =>
    letter.animate(rise, {
      duration: RISE.duration,
      delay: RISE.delay + index * RISE.stagger,
      fill: "both",
    }),
  );
  const rule = cover.querySelector(".cover2__rule");
  if (rule) {
    animations.push(
      rule.animate(
        sampled((p) => `scale(${quintInOut(p)}, 1)`),
        { ...DRAW, fill: "backwards" },
      ),
    );
  }

  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    words.forEach((word) => word.restore());
  };
  const last = animations[letters.length - 1];
  if (last) last.onfinish = restore;
  return () => {
    animations.forEach((animation) => animation.cancel());
    restore();
  };
}
