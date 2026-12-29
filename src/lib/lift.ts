/* Where a picture goes when it is lifted off its page, and how it gets there. */

export interface Size {
  width: number;
  height: number;
}

/** Room round the lifted picture, for the way out above it and the caption
    below it. */
const SIDE = 16;
const ENDS = 64;
/** Growing less than this is not worth the lift, so the picture runs past the
    sides of the window instead and the reader moves it. */
const WORTH_IT = 1.25;
const PAST_THE_SIDES = 2.4;
/** A phone on its side has no height to fit a picture into. It runs past the
    top and foot of a window this short as well. */
const SHORT = 500;
const PAST_THE_ENDS = 1.5;

/** The size a picture is held at. It fits the window. A wide picture on an
    upright phone already fills it, so that one fills the height it can. */
export function liftedSize(picture: Size, onPage: number, view: Size): Size {
  const ratio = picture.width / picture.height;
  const tallest = (view.height - 2 * ENDS) * ratio;
  const fit = Math.min(picture.width, view.width - 2 * SIDE, tallest);
  const reach = view.height < SHORT ? Math.max(tallest, onPage * PAST_THE_ENDS) : tallest;
  const width =
    fit >= onPage * WORTH_IT
      ? fit
      : Math.max(fit, Math.min(picture.width, onPage * PAST_THE_SIDES, reach));
  return { width: Math.floor(width), height: Math.floor(width / ratio) };
}

/** How the held picture must be moved, shrunk and cropped to lie exactly on
    its place on the page, which can show less of it. */
export function backOnPage(held: DOMRect, place: DOMRect) {
  const scale = Math.max(place.width / held.width, place.height / held.height);
  const cut = (shown: number, whole: number) =>
    Math.max(0, (1 - shown / (whole * scale)) / 2) * 100;
  const x = place.left + place.width / 2 - (held.left + held.width / 2);
  const y = place.top + place.height / 2 - (held.top + held.height / 2);
  return {
    transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${scale.toFixed(4)})`,
    clipPath: `inset(${cut(place.height, held.height).toFixed(2)}% ${cut(place.width, held.width).toFixed(2)}%)`,
  };
}
