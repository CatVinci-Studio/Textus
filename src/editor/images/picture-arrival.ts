// A picture that had to be fetched fades in when it arrives; one the engine
// already had (it loads within a frame or two of being asked for) shows at
// once, and so do the rest when many arrive together - a page of photos
// opening is not a page of fades.

import { PICTURE_AT_HAND_MS } from "../../platform/utils/timing";

/** The most pictures fading in at one time. */
const MOST_AT_ONCE = 6;
/** The mark the stylesheet fades (editor-media.css). */
const ARRIVED = "data-arrived";

let fading = 0;

/** Watches `img`: `asked()` as each new source is set on it. */
export function fadesInOnArrival(
  img: HTMLImageElement,
  now: () => number = () => performance.now(),
): { asked: () => void } {
  let askedAt: number | null = null;
  const done = () => {
    if (!img.hasAttribute(ARRIVED)) return;
    img.removeAttribute(ARRIVED);
    fading--;
  };
  img.addEventListener("load", () => {
    const waited = askedAt === null ? 0 : now() - askedAt;
    askedAt = null;
    if (waited < PICTURE_AT_HAND_MS || fading >= MOST_AT_ONCE) return;
    if (img.hasAttribute(ARRIVED)) return;
    fading++;
    img.setAttribute(ARRIVED, "");
  });
  img.addEventListener("animationend", done);
  img.addEventListener("animationcancel", done);
  img.addEventListener("error", done);
  return {
    asked: () => {
      askedAt = now();
      done();
    },
  };
}
