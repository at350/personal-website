/** Pure planning and timing for a fast multi-sheet page riffle. */

export const RIFFLE_VISIBLE_MAX = 5;
export const RIFFLE_LEAF_DURATION = 0.34;
export const RIFFLE_STAGGER = 0.045;

export interface RiffleTransition {
  from: number;
  to: number;
  direction: 1 | -1;
  /** Every physical sheet crossed, in turn order. */
  sheets: readonly number[];
  /** Representative sheets rendered when the jump crosses more than five. */
  visibleSheets: readonly number[];
}

export interface RiffleStackCounts {
  left: number;
  right: number;
  flying: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Physical sheet boundaries crossed while moving between two spreads. */
export function crossedSheets(from: number, to: number): number[] {
  if (from === to) return [];
  const direction: 1 | -1 = to > from ? 1 : -1;
  const sheets: number[] = [];

  for (
    let sheet = direction === 1 ? from : from - 1;
    direction === 1 ? sheet < to : sheet >= to;
    sheet += direction
  ) {
    sheets.push(sheet);
  }

  return sheets;
}

/**
 * Cap the rendered packet while preserving its first sheet, last sheet, and
 * physical order. Long jumps still land at the exact destination.
 */
export function sampleRiffleSheets(
  sheets: readonly number[],
  maxVisible = RIFFLE_VISIBLE_MAX,
): number[] {
  const limit = Math.max(0, Math.floor(maxVisible));
  if (limit === 0 || sheets.length === 0) return [];
  if (sheets.length <= limit) return [...sheets];
  if (limit === 1) return [sheets[0]!];

  return Array.from({ length: limit }, (_, index) => {
    const sourceIndex = Math.round((index * (sheets.length - 1)) / (limit - 1));
    return sheets[sourceIndex]!;
  });
}

export function createRiffleTransition(
  from: number,
  to: number,
  maxVisible = RIFFLE_VISIBLE_MAX,
): RiffleTransition | null {
  const sheets = crossedSheets(from, to);
  if (sheets.length < 2) return null;
  return {
    from,
    to,
    direction: to > from ? 1 : -1,
    sheets,
    visibleSheets: sampleRiffleSheets(sheets, maxVisible),
  };
}

/** The same packet with one more leaf behind it, or a packet of that one leaf.
    `landing` is the spread the book was going to stop at. */
export function followRiffle(
  riffle: RiffleTransition | null,
  landing: number,
  direction: 1 | -1,
): RiffleTransition {
  const sheet = direction === 1 ? landing : landing - 1;
  return {
    from: riffle?.from ?? landing,
    to: landing + direction,
    direction,
    sheets: [...(riffle?.sheets ?? []), sheet],
    visibleSheets: [...(riffle?.visibleSheets ?? []), sheet],
  };
}

/** When each leaf of a packet takes off, in seconds on the packet's clock.
    Leaves already up keep their times; the ones that joined since go at once,
    but never on top of the leaf before them. */
export function riffleLaunches(
  launched: readonly number[],
  visibleCount: number,
  now: number,
): number[] {
  const launches = launched.slice(0, visibleCount);
  while (launches.length < visibleCount) {
    const previous = launches[launches.length - 1];
    launches.push(
      previous === undefined ? now : Math.max(now, previous + RIFFLE_STAGGER),
    );
  }
  return launches;
}

/** When the last leaf of a packet is down. */
export function riffleDuration(launches: readonly number[]): number {
  const last = launches[launches.length - 1];
  return last === undefined ? 0 : last + RIFFLE_LEAF_DURATION;
}

/** Eased 0..1 completion for a leaf that took off at `launch`. */
export function riffleLeafCompletion(elapsed: number, launch: number): number {
  const linear = clamp01((elapsed - launch) / RIFFLE_LEAF_DURATION);
  return linear * linear * (3 - 2 * linear);
}

/** Physical page-turn progress: forward is 0→1; backward is 1→0. */
export function riffleLeafProgress(
  elapsed: number,
  launch: number,
  direction: 1 | -1,
): number {
  const completion = riffleLeafCompletion(elapsed, launch);
  return direction === 1 ? completion : 1 - completion;
}

/** Static stacks while every crossed sheet is represented by the flying packet. */
export function riffleStackCounts(
  totalLeaves: number,
  transition: Pick<RiffleTransition, "from" | "to">,
): RiffleStackCounts {
  const left = Math.min(transition.from, transition.to);
  const right = totalLeaves - Math.max(transition.from, transition.to);
  return {
    left,
    right,
    flying: Math.abs(transition.to - transition.from),
  };
}
