/** The caret's height, in the block's text size. */
const CARET_EM = 1.25;
/** Its width on screen, whatever the text's size. */
const CARET_PX = 2;

interface Box {
  top: number;
  bottom: number;
  left: number;
}

interface CaretPlace {
  /** Where the browser (or the editor) puts the caret, on screen. */
  at: Box;
  /** A picture beside the caret, on screen: the caret stands as tall. */
  picture: { top: number; height: number } | null;
  /** The block's text size as drawn; 0 when there is none. */
  fontSize: number;
  dpr: number;
  /** The editor's top left corner, on screen. */
  root: { left: number; top: number };
}

/**
 * Where the drawn caret goes, from the editor's corner: on whole screen
 * pixels (its left, top, width and height) and as wide at any text size;
 * in between it drew thick and soft.
 */
export function caretBox(place: CaretPlace) {
  const { at, picture, fontSize, dpr, root } = place;
  const onPixel = (v: number) => Math.round(v * dpr) / dpr;
  const tall = onPixel(
    picture
      ? picture.height
      : fontSize
        ? fontSize * CARET_EM
        : at.bottom - at.top,
  );
  const middle = picture
    ? picture.top + picture.height / 2
    : (at.top + at.bottom) / 2;
  const top = onPixel(middle - tall / 2);
  return {
    x: onPixel(at.left) - root.left,
    y: top - root.top,
    height: tall,
    width: Math.max(1, Math.round(CARET_PX * dpr)) / dpr,
  };
}
