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
  /** An empty column beside the real one, at the zoom being shown: where
   *  the text will start once it lands is read off it. */
  stand: HTMLElement;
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
  column.parentElement.append(stand);
  const box = column.getBoundingClientRect();
  column.style.transformOrigin = `${textLeft - box.left}px ${y - box.top}px`;
  column.style.willChange = "transform";
  return { tab, base, x, line: y, column, textLeft, stand };
}

/** Where `column`'s text starts across, on screen. */
function leftOfText(column: HTMLElement): number {
  return (
    column.getBoundingClientRect().left +
    (parseFloat(getComputedStyle(column).paddingLeft) || 0)
  );
}

/** The column drawn at `zoom`, before it is laid out at it: grown from
 *  where its text will start, not from its middle - a column as wide as
 *  the pane can't grow, and its text jumped back across as it landed. */
export function showPreview(preview: ZoomPreview, zoom: number): void {
  const { stand, column, textLeft, base } = preview;
  stand.style.setProperty("--content-zoom", String(zoom));
  const across = leftOfText(stand) - textLeft;
  column.style.transform = `translateX(${across}px) scale(${zoom / base})`;
}

/** Back to the column as laid out: called just before the real zoom. */
export function endPreview(preview: ZoomPreview): void {
  const { style } = preview.column;
  style.transform = "";
  style.transformOrigin = "";
  style.willChange = "";
  preview.stand.remove();
}
