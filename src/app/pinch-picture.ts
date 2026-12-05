/**
 * A pinch's picture (live-pinch.ts): the document's column as it is laid
 * out, drawn scaled on the compositor (a transform, no layout) as a map
 * follows the fingers, and the empty column its look at a zoom is read
 * off.
 *
 * The stand: an `.editor-content` beside the real one, empty, with the
 * same rules (width, centring, a gutter that grows with the zoom, the
 * type that follows the column's width): at any zoom, where the text
 * starts across and how big it is, laid out in a box of its own - cheap
 * at every frame, and the same formulas as the landing's, the
 * stylesheets' alone.
 *
 * The picture: grown about the fingers' line from where its text starts,
 * by how much the type grows, moved across to where the landing puts the
 * text, and no further up or down than the landing can scroll (the
 * page's first line never below where it starts, its last never above
 * where it ends).
 */

/** The column's text at some zoom: where it starts across on screen, and
 *  its size drawn (the type in the document's own px times the zoom). */
interface Look {
  zoom: number;
  left: number;
  drawn: number;
  /** The room from the text's left edge to the page's right one, on
   *  screen: as far as a block wider than the text runs. */
  room: number;
}

export interface PinchPicture {
  /** The column's text at `zoom`, read off the stand. */
  at(zoom: number): Look;
  /** The column, laid out as `laid`, drawn as `now` would lay it out. */
  draw(laid: Look, now: Look): void;
  /** Drawn as laid out again (a layout replaces the picture). */
  clear(): void;
  remove(): void;
}

/** Where `column`'s text starts across, on screen, and how wide it is. */
function textBox(column: HTMLElement): { left: number; width: number } {
  const box = column.getBoundingClientRect();
  const style = getComputedStyle(column);
  const left = parseFloat(style.paddingLeft) || 0;
  const right = parseFloat(style.paddingRight) || 0;
  return { left: box.left + left, width: box.width - left - right };
}

/** How far down the picture moves (up, negative) so the text, drawn from
 *  `top` to `bottom` on screen, is no further than a scroll can leave
 *  it: its top no lower than `topMost`, else its bottom no higher than
 *  `bottomLeast`. A text shorter than the screen keeps to its top. */
export function keptInReach(
  top: number,
  bottom: number,
  topMost: number,
  bottomLeast: number,
): number {
  if (top > topMost) return topMost - top;
  if (bottom < bottomLeast)
    return Math.min(bottomLeast - bottom, topMost - top);
  return 0;
}

/** For `column` (`.editor-content`) in `scroller`, held still at viewport
 *  `line`. */
export function pinchPicture(
  column: HTMLElement,
  line: number,
  scroller: HTMLElement,
): PinchPicture {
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
  const type = stand.appendChild(document.createElement("div"));
  type.className = "milkdown";
  // As wide as the page's room (editor-lists-tables.css), which the pane's
  // width gives: the real column's, told to it alone.
  const room = type.appendChild(document.createElement("div"));
  room.className = "page-room";
  room.style.width = "var(--page-room)";
  stand.style.setProperty(
    "--doc-pane-w",
    getComputedStyle(column).getPropertyValue("--doc-pane-w"),
  );
  column.after(stand);
  // A transform held from start to end, the picture or none (scale 1): put
  // on or taken off, it lays the column out again, at every switch.
  const still = "translate(0px, 0px) scale(1)";
  column.style.transform = still;
  // Where the column is and its text starts as laid out, read once a
  // picture begins (nothing has moved them since the layout).
  let from: {
    left: number;
    top: number;
    textLeft: number;
    /** The text's top and bottom on screen, and the least and most a
     *  scroll leaves them at. */
    textTop: number;
    textBottom: number;
    topMost: number;
    bottomLeast: number;
  } | null = null;
  const clear = () => {
    if (!from) return;
    from = null;
    column.style.transform = still;
  };
  return {
    at(zoom) {
      stand.style.setProperty("--content-zoom", String(zoom));
      const text = textBox(stand);
      // The type follows the column's width over the zoom (content-base.css),
      // as the column's observer hands it on (column-type.ts).
      stand.style.setProperty("--doc-col-w", `${text.width}px`);
      const size = parseFloat(getComputedStyle(type).fontSize) || 1;
      return {
        zoom,
        left: text.left,
        drawn: size * zoom,
        room: (parseFloat(getComputedStyle(room).width) || 0) * zoom,
      };
    },
    draw(laid, now) {
      if (!from) {
        const box = column.getBoundingClientRect();
        const text = (
          column.querySelector(".milkdown") ?? column
        ).getBoundingClientRect();
        const below =
          scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
        from = {
          left: box.left,
          top: box.top,
          textLeft: textBox(column).left,
          textTop: text.top,
          textBottom: text.bottom,
          topMost: text.top + scroller.scrollTop,
          bottomLeast: text.bottom - Math.max(0, below),
        };
        // No will-change: kept as one picture, the text blurred as it
        // grew. Drawn again at each step instead, sharp.
        column.style.transformOrigin = `${from.textLeft - from.left}px ${line - from.top}px`;
      }
      const scale = now.drawn / laid.drawn;
      const down = keptInReach(
        line - (line - from.textTop) * scale,
        line + (from.textBottom - line) * scale,
        from.topMost,
        from.bottomLeast,
      );
      column.style.transform = `translate(${now.left - laid.left}px, ${down}px) scale(${scale})`;
    },
    clear,
    remove() {
      from = null;
      column.style.transform = "";
      column.style.transformOrigin = "";
      stand.remove();
    },
  };
}
