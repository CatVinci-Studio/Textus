import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import { NodeSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { ownerOf } from "../engine/scroll/scroll-owner";
import { isPhoneLayout } from "../platform/phone-layout";
import { keyboardUp } from "../platform/native-viewport";
import { centresCaret } from "./modes/typewriter-plugin";

/**
 * Where the caret's line is kept when the view brings it into sight: below
 * where the page's text starts (clear of the format bar over it), and on a
 * phone above the format bar riding on the keyboard, a line under that bar
 * counting as out of view.
 */
export function scrollOptions(root: HTMLElement) {
  const topRoom = () => {
    const page = root.closest(".editor-content");
    return page ? parseFloat(getComputedStyle(page).paddingTop) || 5 : 5;
  };
  return {
    handleScrollToSelection: (view: EditorView) =>
      !asked(view) || glideToCaret(view, topRoom(), footRoom(root)),
    scrollMargin: {
      get top() {
        return topRoom();
      },
      right: 5,
      get bottom() {
        return footRoom(root);
      },
      left: 5,
    },
    scrollThreshold: {
      top: 0,
      right: 0,
      get bottom() {
        return footRoom(root) - 5;
      },
      left: 0,
    },
  };
}

/** The room the phone's format bar takes at the page's foot. */
function footRoom(root: HTMLElement): number {
  if (!keyboardUp()) return 5;
  const bar = root
    .closest(".split-pane")
    ?.querySelector<HTMLElement>(":scope > .format-bar");
  return isPhoneLayout() && bar ? bar.offsetHeight + 8 : 5;
}

/** How many transactions have asked for the caret to be brought into
 *  sight (Transaction.scrolledIntoView), counted by the editor's state. */
const askedKey = new PluginKey<number>("scroll-asked");
const scrolled = new WeakMap<EditorView, number>();

/**
 * Whether the view goes to its caret: when an edit asks it to (scrollIntoView), not
 * when the editor merely takes the focus: ProseMirror, finding the caret
 * the browser left at the document's start as focus came, puts its own back
 * and scrolls to it - away from where the page was being read.
 */
function asked(view: EditorView): boolean {
  const count = askedKey.getState(view.state) ?? 0;
  if (count === (scrolled.get(view) ?? 0)) return false;
  scrolled.set(view, count);
  return true;
}

/** Where the selection is drawn: its head, or a selected node's box. */
function selectionBox(view: EditorView): {
  top: number;
  bottom: number;
  left: number;
  right: number;
} {
  const { selection } = view.state;
  const node =
    selection instanceof NodeSelection ? view.nodeDOM(selection.from) : null;
  return node instanceof HTMLElement
    ? node.getBoundingClientRect()
    : view.coordsAtPos(selection.head);
}

/** Scrolls whatever scrolls sideways around `pos` (a wide table) so `at`
 *  is in sight, at once: only the page glides. */
export function revealSideways(
  view: EditorView,
  pos: number,
  at: { left: number; right: number } = view.coordsAtPos(pos),
) {
  const scroller = view.dom.closest(".editor-scroll");
  for (
    let el = view.domAtPos(pos).node.parentElement;
    el && el !== scroller;
    el = el.parentElement
  ) {
    if (el.scrollWidth <= el.clientWidth) continue;
    const box = el.getBoundingClientRect();
    if (at.left < box.left + 5) el.scrollLeft -= box.left + 5 - at.left;
    else if (at.right > box.left + el.clientWidth - 5)
      el.scrollLeft += at.right - (box.left + el.clientWidth - 5);
  }
}

/**
 * Brings the caret into sight as ProseMirror would - sideways at once in
 * a wide table, the page in one short glide that a wheel or a press stops.
 * False where the page isn't the app's scroller: ProseMirror does it.
 */
function glideToCaret(view: EditorView, top: number, foot: number): boolean {
  const owner = ownerOf(view.dom);
  if (!owner) return false;
  revealSideways(view, view.state.selection.head, selectionBox(view));
  // Typewriter mode puts the caret's line at the middle itself.
  if (centresCaret(view)) return true;
  owner.goTo(selectionBox(view), "nearest", {
    margin: top,
    foot,
    glide: "--dur-fast",
  });
  return true;
}

/** The document edited: the page's scroll owner takes its reading anchor
 *  again once laid out, so a later size change above holds the text as it
 *  is now, not as it was before the edit. Its state counts the
 *  transactions that asked to bring the caret into sight (`asked`). */
export const editorScrollPlugin = () =>
  new Plugin<number>({
    key: askedKey,
    state: {
      init: () => 0,
      apply: (tr, count) => (tr.scrolledIntoView ? count + 1 : count),
    },
    view: () => ({
      update(view, prev) {
        if (view.state.doc !== prev.doc) ownerOf(view.dom)?.edited();
      },
    }),
  });

export const anchorAfterEdits = $prose(editorScrollPlugin);
