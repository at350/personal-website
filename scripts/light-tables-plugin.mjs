/* Packs the two tables behind the book's gloss light at build time. three ships
   them as 247 KB of decimal text, about 100 KB on the line. Their half-float
   form is a fifth of that once each number is written as its distance from what
   its neighbours suggest: the tables are smooth, so nearly every one is small.
   The numbers come from the installed three, so an update cannot leave them
   behind. src/book3d/lightTables.ts reads them back. */

import { RectAreaLightTexturesLib } from "three/examples/jsm/lights/RectAreaLightTexturesLib.js";

const ID = "virtual:light-tables";
const SIZE = 64;
const CHANNELS = 4;

/** RGBA half floats, SIZE square, as text: one channel after another, and all
    the low bytes ahead of the high ones, which is how they compress best. */
export function packTable(halves) {
  const count = SIZE * SIZE * CHANNELS;
  if (halves.length !== count) {
    throw new Error(`light-tables: expected ${count} numbers, three has ${halves.length}`);
  }
  const bytes = Buffer.alloc(count * 2);
  let at = 0;
  for (let channel = 0; channel < CHANNELS; channel += 1) {
    const value = (x, y) => (x < 0 || y < 0 ? 0 : halves[(y * SIZE + x) * CHANNELS + channel]);
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const guess = value(x - 1, y) + value(x, y - 1) - value(x - 1, y - 1);
        // Signed 16-bit, then folded so that small either way is a small number.
        const off = ((value(x, y) - guess) << 16) >> 16;
        const folded = ((off << 1) ^ (off >> 15)) & 0xffff;
        bytes[at] = folded & 0xff;
        bytes[at + count] = folded >> 8;
        at += 1;
      }
    }
  }
  return bytes.toString("base64");
}

/** @returns {import("vite").Plugin} */
export function lightTables() {
  return {
    name: "light-tables",
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    load(id) {
      if (id !== `\0${ID}`) return null;
      const { LTC_HALF_1, LTC_HALF_2 } = RectAreaLightTexturesLib.init();
      const packed = [LTC_HALF_1, LTC_HALF_2].map(({ image }) => packTable(image.data));
      return `export const packed = ${JSON.stringify(packed)};`;
    },
  };
}
