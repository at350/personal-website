/* The hairline round a sheet of paper. It shares the sheet's own vertices, so
   it bends with it. */

import * as THREE from "three";

/** A closed line along the rim of a plane of `segments` by `rows`. */
export function sheetOutline(
  sheet: THREE.PlaneGeometry,
  segments: number,
  rows: number,
): THREE.BufferGeometry {
  const outline = new THREE.BufferGeometry();
  outline.setAttribute("position", sheet.getAttribute("position"));
  const indices: number[] = [];
  const columns = segments + 1;
  for (let column = 0; column <= segments; column += 1) indices.push(column);
  for (let row = 1; row <= rows; row += 1) {
    indices.push(row * columns + segments);
  }
  for (let column = segments - 1; column >= 0; column -= 1) {
    indices.push(rows * columns + column);
  }
  for (let row = rows - 1; row > 0; row -= 1) indices.push(row * columns);
  outline.setIndex(indices);
  return outline;
}
