import { contentZoom } from "./tab-zoom";
/**
 * Boxes read inside the document's zoom (`--content-zoom`, CSS `zoom` on the
 * text) as drawn on screen. Chromium and current WebKit report them as
 * drawn; the WebKit in macOS's and iOS's web view reports them as laid out
 * before the zoom, measured from the viewport's corner, so they are scaled
 * by it. Which one this engine does is read off `inside` itself.
 */
export function zoomedRectScale(inside: HTMLElement): number {
  // Its tab's zoom; the window's for an element in none.
  const zoom = contentZoom(inside);
  if (Math.abs(zoom - 1) < 0.01) return 1;
  const drawn = inside.getBoundingClientRect().width;
  const laid = inside.offsetWidth;
  if (!drawn || !laid) return 1;
  return Math.abs(drawn - laid) < Math.abs(drawn - laid * zoom) ? zoom : 1;
}

/** How much bigger than its own CSS px a box read inside the zoom is: the
 *  zoom where the engine reports boxes as drawn (Chromium, so Windows), 1
 *  where it reports them as laid out (macOS's and iOS's WebKit). A size read
 *  there is divided by it before it is written back as CSS px inside the
 *  zoom, or the zoom would apply twice. */
export function rectsPerCssPx(inside: HTMLElement): number {
  return contentZoom(inside) / zoomedRectScale(inside);
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** `box`, read inside the zoom, as drawn: scaled by `scale` from
 *  zoomedRectScale. */
export function asDrawn(box: Box, scale: number): Box {
  if (scale === 1) return box;
  return {
    left: box.left * scale,
    top: box.top * scale,
    right: box.right * scale,
    bottom: box.bottom * scale,
  };
}

/** A point on screen in `root`'s own laid-out units, from its corner: the
 *  zoom it is drawn at taken off. */
export function inLayout(
  root: HTMLElement,
  x: number,
  y: number,
): { x: number; y: number; zoom: number } {
  const r = root.getBoundingClientRect();
  const zoom = r.width / root.offsetWidth || 1;
  return { x: (x - r.left) / zoom, y: (y - r.top) / zoom, zoom };
}
