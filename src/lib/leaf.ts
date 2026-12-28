/* A sheet of the page that bends as it turns. It is cut into upright strips,
   and each frame lays them end to end along the curve of the paper: the free
   edge leads, the bend follows it across, and the bound edge comes last. */

const DURATION = 1100;
/** Frames worked out ahead; the browser fills in between them by itself. */
const FRAMES = 48;
const STRIP_WIDTH = 24;
/** How far the free edge is ahead of the bound one, in parts of the turn. */
const LEAD = 0.5;
/** A hair of the next strip under each one, or the desk shows in the joints. */
const LAP = 0.75;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smooth = (value: number) => {
  const at = clamp01(value);
  return at * at * (3 - 2 * at);
};
export interface StripPose {
  x: number;
  z: number;
  /** Degrees over from lying flat on the right: 180 is flat on the left. */
  over: number;
}

/** Where each strip of a sheet lies when the turn is `progress` done. `widths`
    run from the bound edge to the free one. */
export function leafStrips(progress: number, widths: readonly number[]): StripPose[] {
  const whole = widths.reduce((sum, width) => sum + width, 0);
  let along = 0;
  let x = 0;
  let z = 0;
  return widths.map((width) => {
    const behind = 1 - (along + width / 2) / whole;
    const turn = smooth(progress * (1 + LEAD) - LEAD * behind);
    const pose = { x, z, over: turn * 180 };
    x += width * Math.cos(turn * Math.PI);
    z += width * Math.sin(turn * Math.PI);
    along += width;
    return pose;
  });
}

/** The light comes from above the desk: paper on its edge gets the least. */
const shadeAt = (over: number) => Math.sin(clamp01(over / 180) * Math.PI) ** 1.5;

const layer = (className: string, parent: Element) => {
  const node = document.createElement("div");
  node.className = className;
  parent.append(node);
  return node;
};

/** Lays a copy of `sheet` exactly over it, ready to turn, so what is under it
    can change unseen. Returns the turn. */
export function liftLeaf(sheet: HTMLElement): () => Promise<void> {
  const box = sheet.getBoundingClientRect();
  const top = Math.max(0, box.top);
  const height = Math.min(window.innerHeight, box.bottom) - top;
  // Whole pixels, so that a sheet still lying flat shows no joints.
  const starts = Array.from({ length: Math.ceil(box.width / STRIP_WIDTH) }, (_, index) => index * STRIP_WIDTH);
  const widths = starts.map((start) => Math.min(STRIP_WIDTH, box.width - start));

  const stage = document.createElement("div");
  stage.className = "leaf";
  stage.setAttribute("aria-hidden", "true");
  stage.inert = true;
  // The next sheet can run on below the foot of this one.
  const desk = layer("leaf__desk", stage);
  desk.style.top = `${top + height}px`;
  const shadow = layer("leaf__shadow", stage);
  const paper = layer("leaf__paper", stage);
  for (const node of [shadow, paper]) {
    node.style.left = `${box.left}px`;
    node.style.width = `${box.width}px`;
  }
  paper.style.top = `${top}px`;
  paper.style.height = `${height}px`;

  const cut = sheet.cloneNode(true) as HTMLElement;
  cut.style.width = `${box.width}px`;
  cut.style.setProperty("--case-inset", getComputedStyle(sheet).paddingLeft);
  for (const picture of cut.querySelectorAll("img")) {
    picture.loading = "eager";
    picture.decoding = "sync";
  }

  const pieces = starts.map((start, index) => {
    const strip = layer("leaf__strip", paper);
    strip.style.width = `${widths[index]! + (index < starts.length - 1 ? LAP : 0)}px`;
    strip.style.transform = `translate3d(${start}px, 0, 0)`;
    const front = layer("leaf__face", strip);
    const print = cut.cloneNode(true) as HTMLElement;
    print.style.translate = `${-start}px ${box.top - top}px`;
    front.append(print);
    const back = layer("leaf__face leaf__face--back", strip);
    // One from each side, so the shade runs on smoothly from strip to strip.
    const shades = (face: Element) => [
      layer("leaf__shade", face),
      layer("leaf__shade leaf__shade--right", face),
    ];
    return { strip, frontShades: shades(front), backShades: shades(back) };
  });
  document.body.append(stage);

  return async () => {
    const poses = Array.from({ length: FRAMES + 1 }, (_, frame) => {
      const progress = frame / FRAMES;
      return {
        progress,
        // Carried off the desk on the way over, where there is desk beside it.
        carry: -box.left * smooth((progress - 0.25) / 0.75),
        strips: leafStrips(progress, widths),
      };
    });
    const play = (node: Element, frames: Keyframe[]) =>
      node.animate(frames, { duration: DURATION, fill: "both" });

    pieces.forEach(({ strip, frontShades, backShades }, index) => {
      const at = poses.map(({ strips: laid }) => laid[index]!);
      play(
        strip,
        at.map(({ x, z, over }) => ({
          transform: `translate3d(${x.toFixed(2)}px, 0, ${z.toFixed(2)}px) rotateY(${(-over).toFixed(2)}deg)`,
        })),
      );
      const joints = [index, index + 1].map((joint) =>
        poses.map(({ strips: laid }) => {
          const before = laid[Math.max(0, joint - 1)]!.over;
          const after = laid[Math.min(laid.length - 1, joint)]!.over;
          return shadeAt((before + after) / 2);
        }),
      );
      joints.forEach((dark, side) => {
        play(frontShades[side]!, dark.map((shade) => ({ opacity: 0.34 * shade })));
        // The back is seen from behind, so its sides change places.
        play(backShades[1 - side]!, dark.map((shade) => ({ opacity: 0.2 * shade })));
      });
    });
    play(paper, poses.map(({ carry }) => ({ transform: `translateX(${carry.toFixed(1)}px)` })));
    play(
      shadow,
      poses.map(({ progress, carry, strips: laid }) => {
        const lift = Math.sin(progress * Math.PI) ** 0.6;
        // As far as any of the paper reaches, and a little out from under it.
        const ends = [...laid.map(({ x }) => x), laid.at(-1)!.x];
        const far = progress < 0.5 ? Math.max(...ends) : Math.min(...ends);
        const reach = far / box.width;
        return {
          transform: `translateX(${carry.toFixed(1)}px) scaleX(${(reach + 0.16 * lift).toFixed(3)})`,
          opacity: lift,
        };
      }),
    );
    play(desk, poses.map(({ progress }) => ({ opacity: 1 - smooth(progress / 0.3) })));
    await Promise.allSettled(stage.getAnimations({ subtree: true }).map(({ finished }) => finished));
    stage.remove();
  };
}
