import type { EditorView } from "@codemirror/view";
import {
  blockAt,
  holdBlock,
  holdText,
  textAt,
} from "../engine/controls/scroll-hold";

/// How a zoom step keeps the text under the pointer where it was, in a
/// rendered pane and in a source one (useZoom.ts).

/** A source pane's anchor while a zoom waits for CodeMirror's measure. */
const heldSource = new WeakMap<
  HTMLElement,
  { pos: number; into: number; line: number; zoom: number }
>();

/** Whether CodeMirror has measured since a zoom step, and so scrolled
 *  `source` to the line the step held. */
export const sourceMeasured = (source: HTMLElement) => !heldSource.has(source);

/// Keeps the line at viewport y `line` in place: the character at `x` on
/// it (or `held`, read off a pinch's preview), else the block under it
/// keeps its share of its height. Scaling the offset alone drifts as text
/// rewraps.
export function holdRendered(
  scroller: HTMLElement,
  content: Element,
  x: number,
  line: number,
  prev: number,
  next: number,
  setZoomVar: () => void,
  held = textAt(content, x, line),
) {
  if (held) {
    holdText(scroller, held, setZoomVar);
    return;
  }
  const blocks = content.querySelector(".ProseMirror");
  const block = blocks && blockAt(blocks, line);
  if (block) {
    holdBlock(scroller, block, line, setZoomVar);
    return;
  }
  // Below the last block: the column's padding is outside the zoomed node,
  // so only the distance INTO the content scales.
  const top = scroller.getBoundingClientRect().top;
  const anchor = line - top;
  const contentTop = () =>
    content.getBoundingClientRect().top - top + scroller.scrollTop;
  const before = contentTop();
  const into = Math.max(0, scroller.scrollTop + anchor - before);
  setZoomVar();
  scroller.scrollTop = contentTop() + (into * next) / prev - anchor;
}

/// The same for the source editor's scroller, whose text grows by its font
/// size (the pane isn't zoomed). CodeMirror keeps a line of its own still
/// while heights change and only knows the new ones once it measures, so
/// the line under the pointer is handed to it to put back.
export function holdSource(
  source: HTMLElement,
  cm: EditorView,
  line: number,
  prev: number,
  next: number,
  setZoomVar: () => void,
) {
  // Steps that come before CodeMirror has measured keep the first one's
  // anchor: until then its heights are the old zoom's.
  let held = heldSource.get(source);
  if (!held) {
    const block = cm.lineBlockAtHeight(line - cm.documentTop);
    held = {
      pos: block.from,
      into: line - cm.documentTop - block.top,
      line,
      zoom: prev,
    };
    heldSource.set(source, held);
    cm.requestMeasure({
      read: () => null,
      write: () => heldSource.delete(source),
    });
  }
  setZoomVar();
  const scroll = (cm.constructor as typeof EditorView).scrollIntoView;
  cm.dispatch({
    effects: scroll(held.pos, {
      y: "start",
      yMargin:
        held.line -
        source.getBoundingClientRect().top -
        (held.into * next) / held.zoom,
    }),
  });
}
