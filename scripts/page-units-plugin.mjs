/* Lets a stylesheet measure in cqh on a page that has no fixed height.

   Spreads are set in cqw and cqh, hundredths of the page's width and height.
   A page of the stacked reader grows with its text, so it can offer a width
   and no height, and the browser then measures cqh against the window: a tall
   window spread the cover until its lines ran together, a short one closed it
   up. So each cqh is printed as `calc(6 * var(--cqh, 1cqh))`. The reader says
   what one is worth on its paper (src/styles/reader.css); the book and the
   phone, whose pages have a height, say nothing and keep the real unit. */

const CQH = /(?<![\w.-])(-?\d*\.?\d+)cqh\b/g;

export const inPageUnits = (value) => value.replace(CQH, "calc($1 * var(--cqh, 1cqh))");

/** @returns {import("postcss").Plugin} */
export function pageUnits() {
  return {
    postcssPlugin: "page-units",
    // Once a sheet, not once a declaration: what this prints holds a cqh too.
    Once(root) {
      root.walkDecls((declaration) => {
        declaration.value = inPageUnits(declaration.value);
      });
    },
  };
}
