import type { EditorView } from "@codemirror/view";
import {
  blockAnchor,
  firstBelow,
  textAnchor,
  type Anchor,
} from "../ui/scroll/anchor";

/// What a zoom step holds still under the pointer: in a rendered pane the
/// anchor its scroll owner holds through the zoom (engine/scroll), in a
/// source one the line handed to CodeMirror (useZoom.ts).

/** The anchor at viewport point (`x`, `line`) in a rendered pane's
 *  `content`: the character there, else the block under the line keeping
 *  its share of its height (more than all of it below the last block).
 *  Over a drawing (a plugin's page, a diagram) the drawing itself: it has
 *  no characters, and the nearest one in the text would let it slide out
 *  from under the fingers - a pinch over a page then loses its end. */
export function zoomAnchor(
  scroller: HTMLElement,
  content: Element,
  x: number,
  line: number,
): Anchor | null {
  const top = scroller.getBoundingClientRect().top;
  const blocks = content.querySelector(".ProseMirror");
  const drawing = drawingAt(blocks, x, line);
  if (drawing) return blockAnchor(drawing, blocks!, line, top);
  const text = textAnchor(content, x, line, top);
  if (text) return text;
  const children = blocks?.children;
  if (!blocks || !children?.length) return null;
  const at = Math.min(firstBelow(children, line), children.length - 1);
  return blockAnchor(children[at]!, blocks, line, top);
}

/** The block of `blocks` drawn at (`x`, `y`) that is a drawing, not
 *  text (contenteditable=false), if one is. */
function drawingAt(
  blocks: Element | null,
  x: number,
  y: number,
): Element | null {
  const hit = blocks && document.elementFromPoint(x, y);
  const drawn = hit?.closest('[contenteditable="false"]');
  if (!drawn || !blocks!.contains(drawn)) return null;
  let block: Element = drawn;
  while (block.parentElement && block.parentElement !== blocks)
    block = block.parentElement;
  return block.parentElement === blocks ? block : null;
}

/** A source pane's anchor while a zoom waits for CodeMirror's measure. */
const heldSource = new WeakMap<
  HTMLElement,
  { pos: number; into: number; line: number; zoom: number }
>();

/// The same for the source editor's scroller, whose text grows by its font
/// size (the pane isn't zoomed). CodeMirror keeps its own scroller and
/// only knows its new heights once it measures, so the line under the
/// pointer is handed to its own scrollIntoView, resolved in that measure.
/// Steps that come before it has measured keep the first one's anchor:
/// until then its heights are the old zoom's.
export function holdSource(
  source: HTMLElement,
  cm: EditorView,
  line: number,
  prev: number,
  next: number,
  setZoomVar: () => void,
) {
  let held = heldSource.get(source);
  if (!held) {
    const block = cm.lineBlockAtHeight(line - cm.documentTop);
    // From the line's first character's top, not its box's: that is the
    // rect scrollIntoView aligns, half the line's leading inside the box,
    // which grows with the zoom - measured from the box, each step drifted
    // up by it.
    const glyph = cm.coordsAtPos(block.from, 1)?.top;
    held = {
      pos: block.from,
      into: line - (glyph ?? cm.documentTop + block.top),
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
