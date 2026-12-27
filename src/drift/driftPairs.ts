/* How much depth two pages need between them so that neither is seen to pass
   through the other. Nothing here moves a page; driftClearance does that. */
import {
  DRIFT_DEV_GRID,
  DRIFT_SHEET_MAX_DEVIATION,
  PAIR_FLEX_SLACK,
} from "./driftTuning";
import { clamp } from "./driftMath";
import type { DriftField, DriftLeafState } from "./driftState";

/** Do the two pages cover any common ground on screen? Answered from the
    footprints the carriers actually project — a rotated page reaches out to
    its half-DIAGONAL, so two centres far enough apart to look clear can still
    have their corners over one another — widened by how far a solved sheet is
    allowed to stray outside its carrier. Conservative on purpose: a pair
    wrongly called clear gets no clearance enforced at all, which is the one
    error that shows up as pages passing through each other. */
function pairOverlaps(
  field: DriftField,
  a: DriftLeafState,
  b: DriftLeafState,
) {
  const halfW = field.pw / 2;
  const halfH = field.ph / 2;
  const margin = DRIFT_SHEET_MAX_DEVIATION;
  const ax =
    halfW * a.scale * Math.abs(a.axisUX) +
    halfH * a.scale * Math.abs(a.axisVX);
  const ay =
    halfW * a.scale * Math.abs(a.axisUY) +
    halfH * a.scale * Math.abs(a.axisVY);
  const bx =
    halfW * b.scale * Math.abs(b.axisUX) +
    halfH * b.scale * Math.abs(b.axisVX);
  const by =
    halfW * b.scale * Math.abs(b.axisUY) +
    halfH * b.scale * Math.abs(b.axisVY);
  return (
    Math.abs(b.x - a.x) < ax + bx + margin &&
    Math.abs(b.y - a.y) < ay + by + margin
  );
}

/** Depth a pair of tilted planes must hold between them.

    The blunt answer is each page's full depth reach added together, and that
    is what this used to charge. It is wildly pessimistic. Two planes can only
    meet where their footprints overlap, and two planes that lean the SAME way
    never converge at all — they are parallel, and could sit a hair apart at
    any tilt without touching. Charging both of them their full reach priced
    the commonest arrangement in the pile as if it were the worst one, and the
    budget that bought went straight out of the pages' freedom to turn.

    So price what actually closes. Each plane's height over the viewing plane
    is linear in screen position, with gradient g; the pair converges at the
    rate their gradients DIFFER, over the region where they overlap. Both are
    cheap to bound: g falls out of inverting the page's own projection, and
    the overlap is contained in a box around the lens where the two pages'
    circumscribed discs meet. Never charges more than the old full-reach
    answer, so it cannot loosen a gap that was already holding. */
export function pairTilt(
  field: DriftField,
  a: DriftLeafState,
  b: DriftLeafState,
) {
  if (!pairOverlaps(field, a, b)) return 0;
  const gate = a.release * b.release;
  if (gate <= 0) return 0;

  const extA =
    (field.pw / 2) * a.scale * Math.abs(a.axisUZ) +
    (field.ph / 2) * a.scale * Math.abs(a.axisVZ);
  const extB =
    (field.pw / 2) * b.scale * Math.abs(b.axisUZ) +
    (field.ph / 2) * b.scale * Math.abs(b.axisVZ);
  const blunt = extA + extB;

  // Gradient of each page's depth with respect to screen position. The page
  // maps (u, v) along its own axes onto the viewing plane; invert that and
  // the depth per screen unit falls out. A page seen edge-on projects to a
  // sliver, the inverse blows up, and the blunt answer is the right one.
  const detA = a.axisUX * a.axisVY - a.axisVX * a.axisUY;
  const detB = b.axisUX * b.axisVY - b.axisVX * b.axisUY;
  if (Math.abs(detA) < 1e-3 || Math.abs(detB) < 1e-3) return gate * blunt;
  const gax = (a.axisVY * a.axisUZ - a.axisUY * a.axisVZ) / detA;
  const gay = (a.axisUX * a.axisVZ - a.axisVX * a.axisUZ) / detA;
  const gbx = (b.axisVY * b.axisUZ - b.axisUY * b.axisVZ) / detB;
  const gby = (b.axisUX * b.axisVZ - b.axisVX * b.axisUZ) / detB;
  const dgx = gbx - gax;
  const dgy = gby - gay;

  // Bound the overlap. Each page sits inside a disc of its half-diagonal;
  // where two discs meet is a lens, and the lens sits inside a small box
  // aligned with the line between the centres.
  const halfDiag = Math.hypot(field.pw / 2, field.ph / 2);
  const ra = halfDiag * a.scale;
  const rb = halfDiag * b.scale;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const centres = Math.hypot(dx, dy);

  let cx: number;
  let cy: number;
  let reach: number;
  if (centres <= Math.abs(ra - rb) + 1e-3) {
    // One disc sits inside the other, so the overlap IS the smaller page.
    // Worth its own branch: the chord below is only defined for discs that
    // properly cross, and on a nested pair it collapses to nothing — which
    // would hand back a gap of zero for two pages sitting right on top of
    // one another, the very case that needs the most room.
    const inner = Math.min(ra, rb);
    const smaller = ra <= rb ? a : b;
    cx = smaller.x;
    cy = smaller.y;
    reach = inner * Math.hypot(dgx, dgy);
  } else {
    const ux = dx / centres;
    const uy = dy / centres;
    const along = Math.max(0, (ra + rb - centres) / 2);
    const foot = clamp(
      (centres * centres + ra * ra - rb * rb) / (2 * centres),
      -ra,
      ra,
    );
    // How far the shared area reaches to either side of the line of centres.
    // The chord where the two outlines cross is the answer only while each
    // page's own widest point lies outside the other; once one of them falls
    // inside, the shared area bulges out to that page's full width and the
    // chord badly understates it — which for two pages nearly on top of one
    // another is a gap missed, not a gap trimmed.
    let across = Math.sqrt(Math.max(0, ra * ra - foot * foot));
    if (Math.hypot(centres, rb) <= ra) across = Math.max(across, rb);
    if (Math.hypot(centres, ra) <= rb) across = Math.max(across, ra);
    const offset = Math.min(ra, Math.max(-ra, centres - rb + along));
    cx = a.x + ux * offset;
    cy = a.y + uy * offset;
    // Support of the box in the direction the planes converge.
    reach =
      along * Math.abs(dgx * ux + dgy * uy) +
      across * Math.abs(-dgx * uy + dgy * ux);
  }

  // Depth already between the two surfaces at the middle of that overlap.
  // A pair leaning apart there has bought some of its own clearance.
  const bias =
    (gbx * (cx - b.x) + gby * (cy - b.y)) -
    (gax * (cx - a.x) + gay * (cy - a.y));

  const measured = reach - bias;
  return gate * clamp(measured, 0, blunt);
}

/**
 * Real collision between the DRAWN sheets, rather than a worst-case
 * allowance for how far they might bend. Walk the lower sheet's cells, find
 * where each sits on the upper sheet, and ask how far the two surfaces
 * actually close on each other there. Pages rippling the same way locally
 * need almost nothing; the gap grows only where they would genuinely meet —
 * which is what lets a page bend freely without paying for it in clearance
 * everywhere else.
 */
export function pairFlex(
  field: DriftField,
  lower: DriftLeafState,
  upper: DriftLeafState,
) {
  if (!pairOverlaps(field, lower, upper)) return 0;
  const gate = lower.release * upper.release;
  if (gate <= 0) return 0;

  const N = DRIFT_DEV_GRID;
  const halfWL = (field.pw / 2) * lower.scale;
  const halfHL = (field.ph / 2) * lower.scale;
  const halfWU = (field.pw / 2) * upper.scale;
  const halfHU = (field.ph / 2) * upper.scale;
  // Half-diagonal of a lower cell, expressed in the upper's normalized uv.
  // The diagonal is used because the cell arrives rotated by the pair's
  // relative orientation, and over-reaching is the safe direction here.
  const cellHalf = Math.hypot(halfWL / N, halfHL / N);
  const cellHalfU = cellHalf / halfWU;
  const cellHalfV = cellHalf / halfHU;
  let closure = 0;

  for (let j = 0; j < N; j += 1) {
    const tv = ((j + 0.5) / N) * 2 - 1;
    for (let i = 0; i < N; i += 1) {
      const tu = ((i + 0.5) / N) * 2 - 1;
      const du = tu * halfWL;
      const dv = tv * halfHL;
      // Where this cell of the lower sheet sits in the viewing plane...
      const wx = lower.x + lower.axisUX * du + lower.axisVX * dv;
      const wy = lower.y + lower.axisUY * du + lower.axisVY * dv;
      // ...and where that lands on the upper sheet.
      const rx = wx - upper.x;
      const ry = wy - upper.y;
      const su = (rx * upper.axisUX + ry * upper.axisUY) / halfWU;
      const sv = (rx * upper.axisVX + ry * upper.axisVY) / halfHU;
      // The sample stands for a whole CELL, not a point: its devMax is the
      // crest of a quarter-page. Testing only the centre for containment
      // would blind the scan to the outer half-cell of every page — the
      // band where two sheets most often overlap edge-on — and report no
      // closure at all there. Test the cell's reach, then clamp the lookup
      // back into the neighbour.
      if (su + cellHalfU < -1 || su - cellHalfU > 1) continue;
      if (sv + cellHalfV < -1 || sv - cellHalfV > 1) continue;
      const clampedU = clamp(su, -1, 1);
      const clampedV = clamp(sv, -1, 1);

      // Conservative: take the deepest dip of every cell the sample could
      // fall in, so sampling can never under-report an approach.
      const ci = clamp(Math.floor(((clampedU + 1) / 2) * N), 0, N - 1);
      const cj = clamp(Math.floor(((clampedV + 1) / 2) * N), 0, N - 1);
      let dipUpper = Infinity;
      for (let nj = Math.max(0, cj - 1); nj <= Math.min(N - 1, cj + 1); nj += 1) {
        for (let ni = Math.max(0, ci - 1); ni <= Math.min(N - 1, ci + 1); ni += 1) {
          const value = upper.devMin[nj * N + ni]!;
          if (value < dipUpper) dipUpper = value;
        }
      }
      if (dipUpper === Infinity) continue;
      const here = lower.devMax[j * N + i]! - dipUpper;
      if (here > closure) closure = here;
    }
  }

  return gate * (closure + PAIR_FLEX_SLACK);
}

/** Total depth a pair needs: their planes, plus their sheets' real shapes. */
export function driftPairClearance(
  field: DriftField,
  lower: DriftLeafState,
  upper: DriftLeafState,
) {
  return pairTilt(field, lower, upper) + pairFlex(field, lower, upper);
}
