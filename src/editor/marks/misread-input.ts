import type { EditorView } from "@milkdown/kit/prose/view";
import { LINK } from "../markdown/link-source";

/** Inline nodes that hold their source as text: text typed right after one
 *  lands in it ("[[Note]] and" linked "Note]] and"). */
const SOURCE_INLINE_NODES = new Set([
  "wikilink",
  "obsidian_embed",
  "html",
  LINK,
  "md_code_span",
  "md_span",
  "math_inline",
]);

/**
 * WKWebView normalizes a caret just outside an inline element to just
 * inside it, so text typed after leaving bold, code or a link arrives
 * inside its content. When the input is inside but the selection isn't, the
 * input is re-routed through the handlers at the real caret. Autopair
 * plugins call this first.
 */
export function redirectMisattributedInput(
  view: EditorView,
  from: number,
  to: number,
  text: string,
): boolean {
  // During IME composition the preedit is ahead of the state, so positions
  // disagree for other reasons, and dispatching would abort the composition.
  if (view.composing) return false;
  if (from !== to) return false;
  const { state } = view;
  const sel = state.selection;
  if (!sel.empty) return false;
  const $typed = state.doc.resolve(from);
  const name = $typed.parent.type.name;
  const inline = SOURCE_INLINE_NODES.has(name);
  if (!inline && name !== "math_block") return false;
  const nodeStart = $typed.before($typed.depth);
  const nodeEnd = $typed.after($typed.depth);
  if (sel.from > nodeStart && sel.from < nodeEnd) return false;
  // A source node's misread caret is the one just outside it; a selection
  // elsewhere is one a click hasn't been read into yet.
  if (inline && sel.from !== nodeStart && sel.from !== nodeEnd) return false;
  // From the state as it is then: a handler may change it and still pass (the
  // bracket autopair takes out the ")" a typed one replaces).
  const deflt = () => view.state.tr.insertText(text, sel.from, sel.to);
  const handled = view.someProp("handleTextInput", (f) =>
    f(view, sel.from, sel.to, text, deflt),
  );
  if (!handled) view.dispatch(deflt());
  return true;
}
