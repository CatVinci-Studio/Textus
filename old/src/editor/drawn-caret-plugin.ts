import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { watchContentZoom } from "../engine/zoom/tab-zoom";
import { caretBox } from "./drawn-caret-box";
import { asDrawn, zoomedRectScale } from "../engine/zoom/zoomed-rects";
import "./drawn-caret.css";

/**
 * The caret drawn in place of the system's, so it is one height through a
 * line, can glide (Smooth caret) and stands where the editor's selection
 * is on every engine: for a caret with nothing selected in a focused
 * editor. Placed by the editor (coordsAtPos, on the side the selection
 * says), not where a web view would paint its own - WebKit paints that
 * after generated content (an AI suggestion's ghost text) and keeps it at
 * an old place for frames after the text under it moved. While an input
 * method composes it stands where the browser's caret is, the one the
 * input method follows. Beside a picture it is as tall as the picture.
 * Placed once a frame at most.
 */
const COMPOSING = ["compositionstart", "compositionupdate", "compositionend"];
/** Events after which the caret may stand elsewhere. */
const MOVES = ["focus", "blur", ...COMPOSING, "input"];

class DrawnCaret {
  private readonly root: HTMLElement;
  private readonly caret = document.createElement("div");
  private frame = 0;
  private blink = false;

  constructor(
    private readonly view: EditorView,
    private readonly glide: () => boolean,
  ) {
    this.root = view.dom.parentElement as HTMLElement;
    this.caret.className = "drawn-caret";
    this.caret.setAttribute("aria-hidden", "true");
    // The editor's alone: an export or a print leaves it out.
    this.caret.dataset.editorChrome = "";
    this.caret.hidden = true;
    this.root.append(this.caret);
    for (const name of COMPOSING)
      view.dom.addEventListener(name, this.heardComposing);
    for (const name of MOVES) view.dom.addEventListener(name, this.schedule);
    document.addEventListener("selectionchange", this.schedule);
    // The lines move under it when the document zooms or the page
    // narrows: placed again then, at the new size.
    this.stopZoom = watchContentZoom(this.schedule, this.root);
    this.resized.observe(this.root);
  }

  private readonly stopZoom: () => void;
  private readonly resized = new ResizeObserver(() => this.schedule());

  private readonly schedule = () => {
    if (!this.frame) this.frame = requestAnimationFrame(this.place);
  };

  /** The browser's caret in this editor, on screen; null where there is
   *  none, a selection, or no box for it. */
  private browserCaret(): DOMRect | null {
    const selection = this.view.dom.ownerDocument.getSelection();
    if (!selection?.rangeCount || !selection.isCollapsed) return null;
    if (!this.view.dom.contains(selection.focusNode)) return null;
    const range = this.pastComposed(selection.getRangeAt(0));
    const rects = range.getClientRects();
    const box = rects.length ? rects[rects.length - 1] : null;
    return box && box.height > 0 ? box : null;
  }

  /** At a soft wrap the editor's one position is two places, the end of
   *  the line above and the start of the next: the browser's caret, at
   *  the same position, knows which (End, a click past the line's end),
   *  and its box is read from the layout as it is now. */
  private wrappedAbove(
    live: DOMRect | null,
    own: { top: number },
  ): DOMRect | null {
    if (!live || live.bottom > own.top + 1) return null;
    const selection = this.view.dom.ownerDocument.getSelection();
    if (!selection?.focusNode) return null;
    try {
      const pos = this.view.posAtDOM(
        selection.focusNode,
        selection.focusOffset,
      );
      return pos === this.view.state.selection.head ? live : null;
    } catch {
      return null;
    }
  }

  /** The box of the picture right before or after the caret, if any. */
  private pictureBeside(): DOMRect | null {
    const { $head } = this.view.state.selection;
    const before = $head.nodeBefore?.type.name === "image";
    const after = $head.nodeAfter?.type.name === "image";
    if (!before && !after) return null;
    const pos = before ? $head.pos - $head.nodeBefore!.nodeSize : $head.pos;
    const dom = this.view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement)) return null;
    const img =
      dom instanceof HTMLImageElement ? dom : dom.querySelector("img");
    const box = (img ?? dom).getBoundingClientRect();
    return box.height > 0 ? box : null;
  }

  /** The text an input method is composing, as its last update had it. */
  private composed = "";
  private readonly heardComposing = (event: Event) => {
    this.composed =
      event.type === "compositionupdate"
        ? ((event as CompositionEvent).data ?? "")
        : "";
  };

  /**
   * The browser's caret at the start of the text being composed taken to
   * its end, where Chrome and macOS show it: WebKitGTK with fcitx5-rime
   * reports it before the first letter while you type.
   */
  private pastComposed(range: Range): Range {
    const node = range.startContainer;
    if (
      !this.view.composing ||
      !this.composed ||
      !(node instanceof Text) ||
      !node.data.startsWith(this.composed, range.startOffset)
    )
      return range;
    const end = range.cloneRange();
    end.setStart(node, range.startOffset + this.composed.length);
    end.collapse(true);
    return end;
  }

  /** pictureBeside, as drawn. */
  private drawnPicture(scale: number): DOMRect | null {
    const box = this.pictureBeside();
    if (!box || scale === 1) return box;
    return new DOMRect(
      box.x * scale,
      box.y * scale,
      box.width * scale,
      box.height * scale,
    );
  }

  private readonly place = () => {
    this.frame = 0;
    const { view } = this;
    const live = view.hasFocus() ? this.browserCaret() : null;
    // While an input method composes, the browser's selection is the
    // caret; the editor's catches up when it is done.
    const empty = view.composing ? !!live : view.state.selection.empty;
    // The system's caret hidden for as long as this one may stand in for
    // it, not only while it shows: a class that came and went with the
    // focus or the selection would restyle every line of the document
    // (caret-color is inherited, the root's position lays it out again),
    // in both islands of a split at each click from one to the other.
    // Unfocused or with a selection, the browser draws no caret anyway.
    const drawable = view.editable;
    this.root.classList.toggle("drawn-caret-on", drawable);
    const on = drawable && view.hasFocus() && empty;
    const wasHidden = this.caret.hidden !== false;
    this.caret.hidden = !on;
    if (!on) return;
    const { $head } = view.state.selection;
    // At a line's end after a formula or a picture, the editor keeps a
    // break; its place after it is on the line below: the side before it.
    // After a code block's last newline, the side before is still the
    // line above.
    const atEnd =
      $head.parentOffset === $head.parent.content.size &&
      !$head.nodeBefore?.text?.endsWith("\n");
    // Boxes read inside the document's zoom, as drawn: an engine that
    // reports them as laid out (zoomed-rects.ts) is told so once, here.
    const scale = zoomedRectScale(view.dom);
    const own = view.coordsAtPos($head.pos, atEnd ? -1 : 1);
    const at = asDrawn(
      view.composing && live ? live : (this.wrappedAbove(live, own) ?? own),
      scale,
    );
    // In the editor's own units: the document's zoom taken off. Its width
    // unrounded: offsetWidth's whole pixels put the caret off its pixel.
    const r = this.root.getBoundingClientRect();
    const zoom = r.width / parseFloat(getComputedStyle(this.root).width) || 1;
    // One height through a block, from its text size: bold, code, an
    // equation or a fallback font beside the caret doesn't change it.
    let depth = $head.depth;
    while (depth > 0 && !$head.node(depth).isBlock) depth--;
    const block =
      depth > 0 && $head.node(depth).isTextblock
        ? view.nodeDOM($head.before(depth))
        : null;
    const fontSize =
      block instanceof HTMLElement
        ? parseFloat(getComputedStyle(block).fontSize)
        : 0;
    // Beside a picture it stands as tall as the picture, as in Word.
    const { x, y, height, width } = caretBox({
      at,
      picture: this.drawnPicture(scale),
      fontSize,
      zoom,
      dpr: window.devicePixelRatio || 1,
      root: r,
    });
    // Shown again: it starts where the caret is, not gliding in from
    // where it was last.
    this.caret.classList.toggle("drawn-caret-still", wasHidden);
    this.caret.classList.toggle("drawn-caret-glide", this.glide());
    this.caret.style.transform = `translate(${x}px, ${y}px)`;
    this.caret.style.height = `${height}px`;
    this.caret.style.width = `${width}px`;
    // Each move starts the blink over, solid while the caret moves: a new
    // animation name restarts it without laying the page out again.
    this.blink = !this.blink;
    this.caret.dataset.blink = this.blink ? "a" : "b";
  };

  update() {
    this.schedule();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    for (const name of COMPOSING)
      this.view.dom.removeEventListener(name, this.heardComposing);
    for (const name of MOVES)
      this.view.dom.removeEventListener(name, this.schedule);
    document.removeEventListener("selectionchange", this.schedule);
    this.stopZoom();
    this.resized.disconnect();
    this.root.classList.remove("drawn-caret-on");
    this.caret.remove();
  }
}

export const createDrawnCaretPlugin = (options: { glide: () => boolean }) =>
  $prose(
    () =>
      new Plugin({
        key: new PluginKey("drawn-caret"),
        view: (view) => new DrawnCaret(view, options.glide),
      }),
  );
