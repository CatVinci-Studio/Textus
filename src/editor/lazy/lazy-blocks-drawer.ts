import { onInput } from "../../platform/utils/keys/input-modality";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorState, PluginView } from "@milkdown/kit/prose/state";
import { DecorationSet, type EditorView } from "@milkdown/kit/prose/view";
import { ownerOf, watchSize } from "../../ui/scroll/scroll-owner";
import { watchContentZoom } from "../../ui/zoom/tab-zoom";
import { FrameLoop } from "../../ui/scroll/frame-loop";
import { firstBelow } from "../../ui/scroll/anchor";
import { drawnIsHeld } from "./hold-drawn";
import { flushDomSelection } from "../modes/mode-switch";
import {
  DRAW_AHEAD_SCREENS,
  DRAW_SCREENS,
  KEEP_SCREENS,
  PLACEHOLDER_CLASS,
  releasesFarBlocks,
} from "./lazy-rules";
import { blockNodes, forgetHeights, rememberHeight } from "./lazy-block-views";
import { lazyBlocksKey } from "./lazy-blocks-state";
import { topLevelIndex, topLevelStarts } from "../top-level-blocks";

// Tells the lazy-blocks plugin what is on screen: placeholders within a
// screen of it get drawn, drawn blocks three screens away go back to
// placeholders of their measured height. A job of the page's frame
// (frame-loop.ts), asked for on scrolling, resizing and edits: it reads
// every position with the frame's reads and writes one transaction with
// its writes, so the layout is computed once.

/** Which of the editor's children show which top-level blocks: widgets
 *  between them (a formula's, a diagram's) aren't blocks, so a child's
 *  place says nothing of its block's. One pass, matched in order by node. */
interface BlockElements {
  /** The block index each child shows, or -1 for a widget. */
  blockOf: Int32Array;
  /** The element of each block shown. */
  elementOf: (Element | undefined)[];
}

function blockElements(
  doc: ProseNode,
  children: HTMLCollection,
): BlockElements {
  const blockOf = new Int32Array(children.length).fill(-1);
  const elementOf: (Element | undefined)[] = new Array(doc.childCount);
  let next = 0;
  for (let i = 0; i < children.length && next < doc.childCount; i++) {
    const node = blockNodes.get(children[i]!);
    if (!node || doc.child(next) !== node) continue;
    blockOf[i] = next;
    elementOf[next++] = children[i];
  }
  return { blockOf, elementOf };
}

/** Each editor state's walk of its children: a frame of scrolling, the
 *  caret's frame after it and a release read the same state, and walking
 *  thousands of children for each cost more than all their measuring.
 *  A transaction redraws the children with a new state; new node views
 *  (redraw) do with the same one, and are told by their ends. */
interface Walk extends BlockElements {
  length: number;
  first: Element | null;
  last: Element | null;
}
const walked = new WeakMap<EditorState, Walk>();

/** `view`'s children as blockElements matches them, walked once a state. */
export function blocksOf(view: EditorView): BlockElements {
  const children = view.dom.children;
  const first = children[0] ?? null;
  const last = children[children.length - 1] ?? null;
  const seen = walked.get(view.state);
  if (
    seen &&
    seen.length === children.length &&
    seen.first === first &&
    seen.last === last
  )
    return seen;
  const made = {
    ...blockElements(view.state.doc, children),
    length: children.length,
    first,
    last,
  };
  walked.set(view.state, made);
  return made;
}

/** Not shown (a diagram's hidden source): no place to measure from. */
const shown = (el: Element | null, step: (el: Element) => Element | null) => {
  let at = el;
  while (at && !at.getClientRects().length) at = step(at);
  return at;
};

/** Two adjoining margins as CSS folds them into one: the largest
 *  positive one and the most negative one, summed. */
const fold = (a: number, b: number) => Math.max(a, b, 0) + Math.min(a, b, 0);

/** The margin `el` keeps on `side` as laid out: its own, folded with its
 *  first or last child's where nothing (padding, a border) parts their
 *  edges - a list's last paragraph's margin is the list's. Read from the
 *  boxes as drawn, so a block that contains its children's margins (a
 *  table, a flow root) reads as its own margin alone. */
export function foldedMargin(el: Element, side: "top" | "bottom"): number {
  const style = getComputedStyle(el);
  const own =
    parseFloat(side === "top" ? style.marginTop : style.marginBottom) || 0;
  const child = shown(
    side === "top" ? el.firstElementChild : el.lastElementChild,
    (at) =>
      side === "top" ? at.nextElementSibling : at.previousElementSibling,
  );
  if (!child) return own;
  const box = el.getBoundingClientRect();
  const inner = child.getBoundingClientRect();
  const flush =
    side === "top"
      ? Math.abs(inner.top - box.top) < 0.5
      : Math.abs(inner.bottom - box.bottom) < 0.5;
  return flush ? fold(own, foldedMargin(child, side)) : own;
}

/** The room a block takes between its neighbours: from the margin's edge
 *  of the one above to that of the one below, their margins as they fold
 *  (foldedMargin). A placeholder has no margins, so the margins it shared
 *  with them are its own height, and a run's rooms add up to the run: the
 *  page keeps its height and nothing below moves. In the editor's own
 *  units, as a placeholder's height is written: boxes read inside the
 *  zoom are divided by `scale` (rectsPerCssPx), margins are already. */
export function slotOf(
  el: Element,
  rect: DOMRect,
  released: ReadonlySet<Element> = new Set(),
  scale = 1,
): number {
  const prev = shown(
    el.previousElementSibling,
    (at) => at.previousElementSibling,
  );
  const next = shown(el.nextElementSibling, (at) => at.nextElementSibling);
  const start = prev
    ? prev.getBoundingClientRect().bottom / scale + foldedMargin(prev, "bottom")
    : rect.top / scale - foldedMargin(el, "top");
  const end =
    next && !released.has(next)
      ? next.getBoundingClientRect().top / scale - foldedMargin(next, "top")
      : rect.bottom / scale + foldedMargin(el, "bottom");
  return end - start;
}

interface Plan {
  draw: number[];
  release: number[];
}

/** What should change, from the layout as it is now. `releasing`: off
 *  while the page scrolls, those far away let go once it rests. */
export function plan(
  view: EditorView,
  scroller: Element,
  releasing = true,
): Plan | null {
  const state = lazyBlocksKey.getState(view.state);
  if (!state) return null;
  const { doc } = view.state;
  const starts = topLevelStarts(doc);
  const box = scroller.getBoundingClientRect();
  // A tab in the back has no layout: everything would read as on screen.
  if (box.height === 0) return null;
  const screen = box.height;
  const children = view.dom.children;
  const blocks = blocksOf(view);

  // Placeholders within the further reach, and whether one is near.
  const draw: number[] = [];
  let near = false;
  const bottom = box.bottom + DRAW_AHEAD_SCREENS * screen;
  for (
    let i = firstBelow(children, box.top - DRAW_AHEAD_SCREENS * screen);
    i < children.length;
    i++
  ) {
    const child = children[i];
    const rect = child.getBoundingClientRect();
    if (rect.top > bottom) break;
    const index = blocks.blockOf[i]!;
    if (index < 0 || !child.classList.contains(PLACEHOLDER_CLASS)) continue;
    draw.push(starts[index]);
    near ||=
      rect.bottom >= box.top - DRAW_SCREENS * screen &&
      rect.top <= box.bottom + DRAW_SCREENS * screen;
  }
  if (!near) draw.length = 0;

  const release: number[] = [];
  const far = KEEP_SCREENS * screen;
  // The caret's blocks stay drawn wherever they are (lazy-blocks-state):
  // let go, they would be drawn again at once, frame after frame.
  const { anchor, head } = view.state.selection;
  const caret = new Set([topLevelIndex(doc, anchor), topLevelIndex(doc, head)]);
  const going: { from: number; el: Element; rect: DOMRect; node: ProseNode }[] =
    [];
  const letsGo = releasing && releasesFarBlocks(doc);
  for (const decoration of letsGo ? state.drawn.find() : []) {
    const index = topLevelIndex(doc, decoration.from);
    if (caret.has(index)) continue;
    const el = blocks.elementOf[index];
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.bottom > box.top - far && rect.top < box.bottom + far) continue;
    going.push({ from: decoration.from, el, rect, node: doc.child(index) });
  }
  const released = new Set(going.map((g) => g.el));
  for (const { from, el, rect, node } of going) {
    rememberHeight(view, node, slotOf(el, rect, released));
    release.push(from);
  }
  if (!draw.length && !release.length) return null;
  return { draw, release };
}

const drawers = new WeakMap<Element, LazyBlocksDrawer>();

/** Blocks either side of a jump's target drawn before it is measured: a
 *  screen of short paragraphs, so where it lands is drawn as it will be. */
const AROUND_JUMP = 15;

/**
 * Before code measures `pos` to scroll there (the outline, find, a review
 * note): its block and those around it drawn, so it is measured as it will
 * be. Blocks drawn on the way move it; the glide reads it again each frame
 * (ScrollOwner.goTo).
 */
export function drawAround(view: EditorView, pos: number): void {
  const drawer = drawers.get(view.dom);
  const state = lazyBlocksKey.getState(view.state);
  if (!drawer || !state) return;
  const { doc } = view.state;
  const starts = topLevelStarts(doc);
  const at = topLevelIndex(doc, Math.min(pos, doc.content.size));
  const draw = starts.slice(
    Math.max(0, at - AROUND_JUMP),
    at + AROUND_JUMP + 1,
  );
  view.dispatch(
    view.state.tr
      .setMeta(lazyBlocksKey, { draw })
      .setMeta("addToHistory", false),
  );
}

/** Every block of the editor `editorDom` drawn, for an export that copies
 *  the page; kept drawn until the user next scrolls or types. */
export function drawAllBlocks(editorDom: Element): void {
  const drawer = drawers.get(editorDom);
  if (drawer) drawer.drawAll();
}

/** What scrolls an editor: a document's page, or Source and Preview's
 *  preview. Measured against anything taller (the preview's own column),
 *  every block would read as on screen: all drawn, all measured. */
const SCROLLERS = ".editor-scroll, .split-preview";

export class LazyBlocksDrawer implements PluginView {
  /** Set by drawAll: blocks are drawn, never released, until user input. */
  private holding = false;
  private readonly unheard: () => void;
  private readonly scroller: Element | null;
  private readonly unwatch: () => void;
  private readonly unzoom: () => void;
  private width = 0;
  /** The last read found nothing to draw or let go. */
  private idle = false;
  /** A frame of its own where no owner holds the scroller: a preview's
   *  (a hover card, an embedded note shown apart, the settings' sample). */
  private readonly loop = new FrameLoop({
    paused: () => false,
    held: (write) => write(),
    prologue: () => this.readCaret(),
  });
  /** Its editor's click read before the frame's jobs measure (the
   *  owner's frame prologue). */
  private readonly unprologue: () => void;

  constructor(readonly view: EditorView) {
    this.scroller = view.dom.closest(SCROLLERS) ?? view.dom.parentElement;
    this.scroller?.addEventListener("scroll", this.onScroll, {
      passive: true,
    });
    // Told with the owners' one observer; the page's own watches hold it.
    this.unwatch =
      typeof ResizeObserver === "undefined"
        ? () => {}
        : watchSize(view.dom, { resized: this.onResize, holds: false });
    // Input on its page means the user is back at it, not an export.
    this.unheard = onInput((input) => {
      const at = "event" in input ? input.event.target : null;
      if (at instanceof Node && this.scroller?.contains(at)) this.letGo();
    });
    // A zoom in a column that keeps its width (the pane's) still changes
    // every height.
    this.unzoom = watchContentZoom(() => {
      forgetHeights(this.view);
      this.ask();
    }, view.dom);
    drawers.set(view.dom, this);
    this.unprologue = this.scroller
      ? (ownerOf(this.scroller)?.beforeEachFrame(this.readCaret) ?? (() => {}))
      : () => {};
    this.ask();
  }

  /** A click's caret not yet read (a busy page hears its selectionchange
   *  late) would be overwritten by the old one as blocks redraw; read
   *  before anything is measured, as it may open a block's source. */
  private readonly readCaret = () => {
    if (!this.view.isDestroyed) flushDomSelection(this.view);
  };

  /** Read again after a transaction, unless the last read found nothing
   *  to do and this one can't have changed that: no block drawn or let go,
   *  none added or taken out, nothing shorter to pull a placeholder in. A
   *  key typed in a drawn block reads nothing. */
  update(view?: EditorView, prev?: EditorState): void {
    if (
      prev &&
      view &&
      this.idle &&
      view.state.doc.childCount === prev.doc.childCount &&
      view.state.doc.content.size >= prev.doc.content.size &&
      lazyBlocksKey.getState(view.state)?.flips === DecorationSet.empty
    )
      return;
    this.ask();
  }

  destroy(): void {
    this.loop.stop();
    this.unprologue();
    this.scroller?.removeEventListener("scroll", this.onScroll);
    this.unheard();
    this.unwatch();
    this.unzoom();
    drawers.delete(this.view.dom);
  }

  drawAll(): void {
    this.holding = true;
    this.view.dispatch(
      this.view.state.tr
        .setMeta(lazyBlocksKey, { drawAll: true })
        .setMeta("addToHistory", false),
    );
  }

  /** The drawer's part of the page's frame (frame-loop.ts): it reads what
   *  is near and far now, and returns the one transaction that draws and
   *  releases them, written with the frame's other writes and held by the
   *  page's one anchor. What is far is released only once the page rests:
   *  each change makes the browser restyle a document of thousands of
   *  blocks again. A session (a pinch) or a stretch pauses the frame
   *  itself; nothing is decided here about either. */
  readonly drawNow = (): (() => void) | null => {
    this.idle = false;
    if (this.view.isDestroyed || !this.scroller || this.holding) return null;
    const moving = ownerOf(this.scroller)?.moving() ?? false;
    const next = plan(
      this.view,
      this.scroller,
      !moving && !drawnIsHeld(this.scroller),
    );
    this.idle = !next && !moving;
    if (!next) return null;
    return () => {
      if (this.view.isDestroyed) return;
      // The caret was read in the frame's prologue (readCaret).
      this.change(next);
    };
  };

  private change(meta: { draw?: number[]; release?: number[] }) {
    this.view.dispatch(
      this.view.state.tr
        .setMeta(lazyBlocksKey, meta)
        .setMeta("addToHistory", false),
    );
  }

  private readonly letGo = () => {
    if (!this.holding) return;
    this.holding = false;
    this.ask();
  };

  private readonly onResize = (entry: ResizeObserverEntry) => {
    const width = entry.contentRect.width;
    // Hidden (a tab in the back) changes nothing it measured.
    if (width === 0 || width === this.width) return;
    if (this.width) forgetHeights(this.view);
    this.width = width;
    this.ask();
  };

  /** Scrolled: drawn in the next frame, released once it rests. */
  private readonly onScroll = () => {
    this.ask();
    if (this.scroller) ownerOf(this.scroller)?.atRest(this.drawNow);
  };

  /** Read in the page's next frame, by its owner (or alone, unowned). */
  private readonly ask = () => {
    if (!this.scroller) return;
    const owner = ownerOf(this.scroller);
    if (owner) owner.ask(this.drawNow);
    else this.loop.ask(this.drawNow);
  };
}
