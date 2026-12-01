import { autoTypeSize } from "../editor/column-type";
import { ownerOf } from "../engine/scroll/scroll-owner";

/**
 * A pinch's live look. Zooming the document lays the whole of it out again,
 * which a long one can't do every frame; while the fingers move, the
 * rendered column is scaled on the compositor instead, and the real zoom
 * lands once, when the pinch ends (useZoom.ts).
 */
export interface ZoomPreview {
  tab: HTMLElement;
  /** The zoom the pinch began at. */
  base: number;
  /** The viewport point it holds still (the fingers'), as the real zoom
   *  will: `x` across, on `line`. */
  x: number;
  line: number;
  column: HTMLElement;
  /** Where the text starts across, on screen, at `base`. */
  textLeft: number;
  /** The text's size at `base`, in the document's own units. */
  type: number;
  /** An empty column beside the real one, at the zoom being shown: where
   *  the text will start and how big it will be once it lands are read
   *  off it and the empty document in it. */
  stand: HTMLElement;
  standType: HTMLElement;
  /** Its scroller's owner holds nothing while the column is drawn scaled. */
  endHold: () => void;
}

/** A preview for `tab` about viewport point (`x`, `y`); null where the real zoom is
 *  drawn live: Source mode and split view (CodeMirror lays out only what
 *  shows; the two panes follow each other). */
export function startPreview(
  tab: HTMLElement,
  base: number,
  x: number,
  y: number,
): ZoomPreview | null {
  if (tab.querySelector(".source-view, .split-view")) return null;
  const column = tab.querySelector<HTMLElement>(
    ".editor-scroll .editor-content",
  );
  if (!column?.parentElement) return null;
  const textLeft = leftOfText(column);
  const text = column.querySelector(".milkdown");
  const type = text ? parseFloat(getComputedStyle(text).fontSize) : 0;
  // The same rules (width, centring, a gutter that grows with the zoom)
  // with nothing in it: cheap to lay out at each step.
  const stand = document.createElement("div");
  stand.className = "editor-content";
  stand.setAttribute("aria-hidden", "true");
  Object.assign(stand.style, {
    height: "0",
    paddingTop: "0",
    paddingBottom: "0",
    overflow: "hidden",
    visibility: "hidden",
  });
  const standType = stand.appendChild(document.createElement("div"));
  standType.className = "milkdown";
  column.parentElement.append(stand);
  const box = column.getBoundingClientRect();
  column.style.transformOrigin = `${textLeft - box.left}px ${y - box.top}px`;
  // No will-change: kept as one picture, the text blurred as it grew.
  // Drawn again at each step instead, sharp; still never laid out again.
  const endHold =
    ownerOf(column.parentElement)?.begin() ??
    (() => {
      /* no owner: nothing held */
    });
  return {
    endHold,
    tab,
    base,
    x,
    line: y,
    column,
    textLeft,
    type,
    stand,
    standType,
  };
}

/** Where `column`'s text starts across, on screen, and how wide it is. */
function textBox(column: HTMLElement): { left: number; width: number } {
  const box = column.getBoundingClientRect();
  const style = getComputedStyle(column);
  const left = parseFloat(style.paddingLeft) || 0;
  const right = parseFloat(style.paddingRight) || 0;
  return { left: box.left + left, width: box.width - left - right };
}

const leftOfText = (column: HTMLElement) => textBox(column).left;

/** The column drawn at `zoom`, before it is laid out at it: grown from
 *  where its text will start, not from its middle - a column as wide as
 *  the pane can't grow, and its text jumped back across as it landed. */
export function showPreview(preview: ZoomPreview, zoom: number): void {
  const { stand, standType, column, textLeft, base, type } = preview;
  stand.style.setProperty("--content-zoom", String(zoom));
  const text = textBox(stand);
  // The type follows the column's width over the zoom (column-type.ts):
  // drawn at the zoom alone, the letters shrank a little as it landed.
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  stand.style.setProperty(
    "--doc-auto-size",
    autoTypeSize(text.width, zoom, rem || 16),
  );
  const landing = parseFloat(getComputedStyle(standType).fontSize);
  const scale =
    type && landing ? (zoom * landing) / (base * type) : zoom / base;
  column.style.transform = `translateX(${text.left - textLeft}px) scale(${scale})`;
}

/** Back to the column as laid out: called just before the real zoom. */
export function endPreview(preview: ZoomPreview): void {
  const { style } = preview.column;
  style.transform = "";
  style.transformOrigin = "";
  preview.stand.remove();
  preview.endHold();
}
