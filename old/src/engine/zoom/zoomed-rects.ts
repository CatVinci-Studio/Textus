import { contentZoom } from "./tab-zoom";

/**
 * Boxes read inside the document's zoom (`--content-zoom`, CSS `zoom` on the
 * text) as drawn on screen. Chromium and current WebKit report them as
 * drawn; the WebKit in older macOS's and iOS's web views reports them as
 * laid out before the zoom, measured from the viewport's corner, so they
 * are scaled by it. Which one this engine does is measured once, on a box
 * of its own (`boxesDrawnInZoom`), never guessed from the element read.
 */

/** What CSS zooms the document: the editor's column in every pane. */
const ZOOMED = ".milkdown";

let drawn: boolean | null = null;

/** Whether this engine reports a box inside CSS `zoom` as drawn (twice as
 *  wide inside `zoom: 2`). Measured once; true where nothing can be
 *  measured (no layout), as the engines the app ships on today do. */
export function boxesDrawnInZoom(): boolean {
  if (drawn !== null) return drawn;
  const outer = document.createElement("div");
  outer.style.cssText =
    "position:absolute;visibility:hidden;top:0;left:0;zoom:2";
  const box = document.createElement("div");
  box.style.cssText = "width:10px;height:10px";
  outer.append(box);
  document.body.append(outer);
  const width = box.getBoundingClientRect().width;
  outer.remove();
  drawn = !(Math.abs(width - 10) < 0.5);
  return drawn;
}

/** Measured again (tests). */
export function forgetZoomProbe(): void {
  drawn = null;
}

/** The zoom `el` is drawn at: its tab's inside the document, 1 outside. */
export function zoomAround(el: Element): number {
  return el.closest(ZOOMED) ? contentZoom(el) : 1;
}

/** How much a box read inside `inside`'s zoom is to be scaled to be the
 *  one drawn: the zoom where the engine reports laid-out boxes, else 1. */
export function zoomedRectScale(inside: Element): number {
  const zoom = zoomAround(inside);
  if (Math.abs(zoom - 1) < 0.01) return 1;
  return boxesDrawnInZoom() ? 1 : zoom;
}

/** How much bigger than its own CSS px a box read inside the zoom is: the
 *  zoom where the engine reports boxes as drawn (Chromium, so Windows), 1
 *  where it reports them as laid out. A size read there is divided by it
 *  before it is written back as CSS px inside the zoom, or the zoom would
 *  apply twice. 1 outside the document's zoom. */
export function rectsPerCssPx(inside: Element): number {
  return zoomAround(inside) / zoomedRectScale(inside);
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
  const zoom = zoomAround(root);
  const r = asDrawn(root.getBoundingClientRect(), zoomedRectScale(root));
  return { x: (x - r.left) / zoom, y: (y - r.top) / zoom, zoom };
}
