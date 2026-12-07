import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { caretAt } from "../live-selection";
import type { Typed } from "./rule";

/**
 * After a typed delimiter steps out of a filled span, the rest of its
 * closing run is still coming: the second "*" of a hand-typed "**bold**"
 * must be swallowed too. Remembered per view until the next keystroke.
 */
interface PendingCloser {
  doc: ProseNode;
  pos: number;
  char: string;
  remaining: number;
}
export const pendingClosers = new WeakMap<EditorView, PendingCloser>();

export function swallowPendingCloser({ view, from, text }: Typed): boolean {
  const pending = pendingClosers.get(view);
  if (!pending) return false;
  pendingClosers.delete(view);
  if (
    pending.doc !== view.state.doc ||
    pending.pos !== from ||
    pending.char !== text ||
    pending.remaining <= 0
  )
    return false;
  if (pending.remaining > 1)
    pendingClosers.set(view, { ...pending, remaining: pending.remaining - 1 });
  // Nothing to change, but the caret may have been normalized elsewhere.
  if (view.state.selection.from !== from)
    view.dispatch(caretAt(view.state.tr, from));
  return true;
}
