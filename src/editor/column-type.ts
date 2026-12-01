import { onZoomLayout } from "../engine/zoom/tab-zoom";

/**
 * The document's text size follows its column's width. It was a container
 * query (`0.46875cqi`), but in WebKit a container whose width changes
 * restyles every element inside it, used or not: a window resize or a
 * divider drag with a long document cost a full restyle per frame. So the
 * column's own ResizeObserver hands its width here, written as
 * `--doc-col-w` on the column only when it changes; the formulas that use
 * it (the type's size, an inline formula's preview width) are the
 * stylesheets' alone (content-base.css, editor-media.css).
 */

export interface ColumnType {
  /** The column's content-box width, as its observer reports it. */
  resized: (width: number) => void;
  /** Its width read now, if none was told yet: before a scroll is put
   *  back by it, the type must be the one it will keep. */
  ensure: () => void;
  stop: () => void;
}

/** The content-box width of `column` as laid out now; 0 while hidden. */
function contentWidth(column: HTMLElement): number {
  const style = getComputedStyle(column);
  const px = (value: string) => parseFloat(value) || 0;
  const width = px(style.width);
  return style.boxSizing === "border-box"
    ? width -
        px(style.paddingLeft) -
        px(style.paddingRight) -
        px(style.borderLeftWidth) -
        px(style.borderRightWidth)
    : width;
}

/** Sizes `column`'s type: at once, from its width as laid out (`ensure`,
 *  called as the pane mounts or is shown, before anything is scrolled by
 *  it), then from the widths its observer reports (`resized`), following
 *  its zoom and the look. */
export function typeColumn(column: HTMLElement): ColumnType {
  let width: number | null = null;
  const resized = (next: number) => {
    // Hidden (a tab in the back): nothing drawn to size; the width it had
    // stays on it, for when it is shown again at the same width.
    if (!(next > 0)) return;
    // The same width told again (the observer after the zoom that read
    // it), to a fraction of a pixel: nothing to size anew.
    if (width !== null && Math.abs(next - width) < 0.5) return;
    width = next;
    column.style.setProperty("--doc-col-w", `${next}px`);
  };
  // The gutter grows with the zoom: the width it leaves is read inside
  // the zoom, before the page is held by it.
  const stopZoom = onZoomLayout(() => {
    if (width !== null) resized(contentWidth(column));
  }, column);
  return {
    resized,
    ensure: () => {
      if (width === null) resized(contentWidth(column));
    },
    stop: stopZoom,
  };
}

/** The auto text size, px, the stylesheet gives a document (`.milkdown`)
 *  in `column` at `zoom`, for a live pinch (app/live-pinch.ts): read off a
 *  probe the same rule sizes, beside the document, so the formula stays
 *  the stylesheet's alone. A probe restyles only itself; `remove` takes it
 *  away as the pinch lands. */
export function typeProbe(doc: HTMLElement): {
  at(zoom: number): number;
  remove(): void;
} {
  const probe = document.createElement("div");
  probe.className = "milkdown";
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText =
    "position:absolute;visibility:hidden;pointer-events:none;height:0;overflow:hidden;contain:strict";
  doc.after(probe);
  return {
    at(zoom) {
      probe.style.setProperty("--content-zoom", String(zoom));
      return parseFloat(getComputedStyle(probe).fontSize) || 0;
    },
    remove: () => probe.remove(),
  };
}
