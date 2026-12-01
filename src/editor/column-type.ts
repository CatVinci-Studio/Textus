import { onAppearance } from "../engine/tokens/appearance";
import { contentZoom, onZoomLayout } from "../engine/zoom/tab-zoom";

/**
 * The document's text size as its column's width gives it. It was a
 * container query (`0.46875cqi` in content-base.css), but in WebKit a
 * container whose width changes restyles every element inside it, used
 * or not: a window resize or a divider drag with a long document cost a
 * full restyle of it per frame. The column's own ResizeObserver hands the
 * width here instead, and the size is written as `--doc-auto-size` on the
 * column only when it changes - between about 760 and 1100 px of column;
 * narrower or wider (a split's islands) it is clamped and never moves.
 */

/** content-base.css's limits and slope, in rem and per px of column. */
const MIN_REM = 1.03125;
const MAX_REM = 1.125;
const BASE_REM = 0.80875;
const PER_PX = 0.46875 / 100;

/** `--doc-auto-size` for a column whose content box is `width` px, at the
 *  document's `zoom`, with `rem` px a rem: exactly what
 *  `clamp(1.03125rem, calc(0.80875rem + 0.46875cqi / zoom), 1.125rem)`
 *  gives, in one of three forms. */
export function autoTypeSize(width: number, zoom: number, rem: number): string {
  const grow = (PER_PX * width) / (zoom || 1);
  const size = BASE_REM * rem + grow;
  if (size <= MIN_REM * rem) return `${MIN_REM}rem`;
  if (size >= MAX_REM * rem) return `${MAX_REM}rem`;
  return `calc(${BASE_REM}rem + ${grow}px)`;
}

/** The root's font size: what a rem is. Read again only when the look
 *  changes (a theme may set `html { font-size }`). */
let remPx: number | null = null;
const rem = () =>
  (remPx ??=
    parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);

/** Columns and their content-box widths, as last reported. */
const widths = new WeakMap<Element, number>();

/** Elements as wide at most as a share of their column, by column. */
const shares = new WeakMap<Element, Map<HTMLElement, number>>();

const fit = (el: HTMLElement, share: number, width: number | undefined) => {
  if (width) el.style.maxWidth = `${share * width}px`;
};

/** `el` at most `share` of its column's width, kept so as the column
 *  resizes: what the stylesheet's `80cqi` measured against the column as
 *  a container (a px width inside the zoomed document is zoomed as a cqi
 *  was). Outside a column (a preview of its own), or on an engine with no
 *  column container, the stylesheet stands. */
export function holdColumnShare(el: HTMLElement, share: number): void {
  if (document.documentElement.hasAttribute("data-early-containers")) return;
  const column = el.closest("[data-frame-column]");
  if (!column) return;
  let held = shares.get(column);
  if (!held) shares.set(column, (held = new Map()));
  held.set(el, share);
  fit(el, share, widths.get(column));
}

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
  let written: string | null = null;
  const write = () => {
    if (width === null) return;
    const size = autoTypeSize(width, contentZoom(column), rem());
    if (size === written) return;
    written = size;
    column.style.setProperty("--doc-auto-size", size);
  };
  const stopLook = onAppearance(() => {
    remPx = null;
    write();
  });
  const resized = (next: number) => {
    // Hidden (a tab in the back): nothing drawn to size; the size it had
    // stays on it, for when it is shown again at the same width.
    if (!(next > 0)) return;
    // The same width told again (the observer after the zoom that read
    // it), to a fraction of a pixel: nothing to size anew.
    if (width !== null && Math.abs(next - width) < 0.5) return;
    width = next;
    widths.set(column, next);
    write();
    for (const [el, share] of shares.get(column) ?? []) {
      if (el.isConnected) fit(el, share, next);
      else shares.get(column)?.delete(el);
    }
  };
  // The gutter grows with the zoom: the width it leaves is read inside
  // the zoom, before the page is held by it.
  const stopZoom = onZoomLayout(() => {
    const now = width === null ? 0 : contentWidth(column);
    if (now > 0) resized(now);
    else write();
  }, column);
  return {
    resized,
    ensure: () => {
      if (width === null) resized(contentWidth(column));
    },
    stop: () => {
      stopZoom();
      stopLook();
      widths.delete(column);
    },
  };
}
