/* The gloss light's two tables, as scripts/light-tables-plugin.mjs packed them.
   A chunk of its own: only paper in motion needs it (rectAreaLight.ts). */

import { packed } from "virtual:light-tables";

const SIZE = 64;
const CHANNELS = 4;

/** Undoes packTable: RGBA half floats, SIZE square. */
export function unpackTable(text: string): Uint16Array {
  const bytes = atob(text);
  const count = SIZE * SIZE * CHANNELS;
  const halves = new Uint16Array(count);
  let at = 0;
  for (let channel = 0; channel < CHANNELS; channel += 1) {
    const value = (x: number, y: number) =>
      x < 0 || y < 0 ? 0 : halves[(y * SIZE + x) * CHANNELS + channel]!;
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const guess = value(x - 1, y) + value(x, y - 1) - value(x - 1, y - 1);
        const folded = bytes.charCodeAt(at) | (bytes.charCodeAt(at + count) << 8);
        // The array keeps the low 16 bits, as the packing did.
        halves[(y * SIZE + x) * CHANNELS + channel] = guess + ((folded >> 1) ^ -(folded & 1));
        at += 1;
      }
    }
  }
  return halves;
}

export const lightTables = (): Uint16Array[] => packed.map(unpackTable);
