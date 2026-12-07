import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import {
  TextSelection,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import { LINK } from "../markdown/link-source";
import { isEnclosureName } from "../marks/enclosure-runs";
import {
  atSpanEnd,
  atSpanStart,
  clampToInner,
  innerRange,
  isSpan,
  makeSpan,
  respanOn,
  spanInner,
} from "../marks/span-source";

export interface FormatSpec {
  delim: string;
  rung: number;
}

/** Inline nodes besides text a selection may hold to be made bold or
 *  italic: verbatim ones, with no formatting of their own to clash. */
const WRAPPABLE = new Set(["md_code_span", "math_inline", LINK]);

/** Text in `node` can be wrapped in a span: a paragraph or heading, or
 *  another style's span (bold inside a highlight). Not code, maths or a
 *  link's source. */
export const holdsSpans = (node: ProseNode) =>
  node.inlineContent &&
  !node.type.spec.code &&
  !isScript(node) &&
  (isSpan(node) || !isEnclosureName(node.type.name));

/** A subscript or superscript, `H~2~O` or `x^2^`: read as its text, so
 *  nothing is nested inside. */
const isScript = (node: ProseNode) =>
  isSpan(node) && (node.attrs.sub === true || node.attrs.delim === "^");

/** A span that already gives `spec`: the same, or `***` for bold or italic. */
export const gives = (node: ProseNode, spec: FormatSpec) =>
  isSpan(node) &&
  node.attrs.delim === spec.delim &&
  (node.attrs.rung === spec.rung || node.attrs.rung === 3);

/**
 * `content` ready to go inside one new `spec` span: spans of that style
 * inside give way to their words (a `***` keeps its other half), other
 * styles stay nested. Null when it holds something that can't be wrapped.
 */
export function mergedContent(
  content: Fragment,
  spec: FormatSpec,
): Fragment | null {
  const out: ProseNode[] = [];
  for (let i = 0; i < content.childCount; i++) {
    const child = content.child(i);
    if (child.isText || WRAPPABLE.has(child.type.name)) {
      out.push(child);
      continue;
    }
    if (!isSpan(child)) return null;
    const inner = mergedContent(spanInner(child), spec);
    if (!inner) return null;
    if (!gives(child, spec)) out.push(makeSpan(child.type, child.attrs, inner));
    else if (child.attrs.rung === 3)
      out.push(
        makeSpan(child.type, { ...child.attrs, rung: 3 - spec.rung }, inner),
      );
    else inner.forEach((node) => out.push(node));
  }
  return Fragment.from(out);
}

/** `pos` moved out of every `spec` span it sits inside, to that span's
 *  start (`side` -1) or end (1), so a selection half in bold takes all of
 *  that bold in - with the spans around it (`***` loads as italic around
 *  bold), which stay nested inside the new one. */
export function outOfSpans(
  state: EditorState,
  pos: number,
  side: -1 | 1,
  spec: FormatSpec,
): number {
  const $pos = state.doc.resolve(pos);
  let outer = 0;
  let found = false;
  for (let d = $pos.depth; d > 0 && !$pos.node(d).isTextblock; d--) {
    if (!isSpan($pos.node(d))) break;
    outer = d;
    found ||= gives($pos.node(d), spec);
  }
  if (!found) return pos;
  return side < 0 ? $pos.before(outer) : $pos.after(outer);
}

/** `pos` moved out of the spans whose very start (`side` -1) or end (1) it
 *  sits at: a selection from before a bold to the end of its text is all of
 *  it, one ending inside its text is not. */
function outAtEdges(state: EditorState, pos: number, side: -1 | 1): number {
  for (;;) {
    const $pos = state.doc.resolve(pos);
    const at = side < 0 ? atSpanStart($pos) : atSpanEnd($pos);
    if (!at) return pos;
    pos = side < 0 ? $pos.before() : $pos.after();
  }
}

/** The `spec` span a selection from `from` to `to` is all of, its ends just
 *  inside or just outside, and where it starts and ends. `***` loads as
 *  italic around bold: the span looked for may be inside the one there. */
export function spanCovering(
  state: EditorState,
  from: number,
  to: number,
  spec: FormatSpec,
): { node: ProseNode; from: number; to: number } | null {
  let start = outAtEdges(state, from, -1);
  const end = outAtEdges(state, to, 1);
  let node = state.doc.nodeAt(start);
  if (!node || start + node.nodeSize !== end) return null;
  for (;;) {
    if (gives(node, spec)) break;
    // A span that is all of what this one holds.
    const held: Fragment | null = isSpan(node) ? spanInner(node) : null;
    const inner: ProseNode | null | undefined =
      held?.childCount === 1 ? held.firstChild : null;
    if (!inner || !isSpan(inner)) return null;
    start = innerRange(node, start).from;
    node = inner;
  }
  return gives(node, spec)
    ? { node, from: start, to: start + node.nodeSize }
    : null;
}

/** What of each textblock a selection over several holds, trimmed of edge
 *  whitespace: the ranges a shortcut wraps or unwraps. Code, maths and
 *  enclosure blocks are left out. */
export function blockRanges(
  state: EditorState,
): { from: number; to: number }[] {
  const { from, to } = state.selection;
  const ranges: { from: number; to: number }[] = [];
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.spec.code || isEnclosureName(node.type.name)) return false;
    // Never half a delimiter of a span an end is in.
    const start = clampToInner(state.doc, Math.max(from, pos + 1));
    const end = clampToInner(
      state.doc,
      Math.min(to, pos + 1 + node.content.size),
    );
    // Only a text node's edge whitespace stays outside: spaces in code are code.
    const part = state.doc.slice(start, end).content;
    const edge = (child: ProseNode | null, pattern: RegExp) =>
      child?.isText ? pattern.exec(child.text!)![0].length : 0;
    const lead = edge(part.firstChild, /^\s*/);
    const trail = edge(part.lastChild, /\s*$/);
    if (start + lead < end - trail)
      ranges.push({ from: start + lead, to: end - trail });
    return false;
  });
  return ranges;
}

/**
 * The selection's words, every one already `spec` (spaces at its edges, or
 * an end just outside a span, don't count): each `spec` span they are in
 * taken off, a `***` keeping its other half. One step over any number of
 * blocks. Null when a word isn't `spec`, or there are none.
 */
export function takeOffAll(
  state: EditorState,
  spec: FormatSpec,
): Transaction | null {
  const spans = new Set<number>();
  let words = false;
  let allOn = true;
  for (const range of blockRanges(state))
    state.doc.nodesBetween(range.from, range.to, (node, pos) => {
      if (!allOn || WRAPPABLE.has(node.type.name)) return false;
      if (!node.isText) return true;
      // A span's delimiters are not its words.
      const $at = state.doc.resolve(pos);
      const held = isSpan($at.parent)
        ? innerRange($at.parent, $at.before())
        : { from: pos, to: pos + node.nodeSize };
      const text = node.text!.slice(
        Math.max(0, range.from - pos, held.from - pos),
        Math.max(0, Math.min(range.to, held.to) - pos),
      );
      if (!text.trim()) return false;
      words = true;
      const $pos = state.doc.resolve(Math.max(pos, range.from));
      let on = false;
      for (let d = $pos.depth; d > 0 && !$pos.node(d).isTextblock; d--)
        if (gives($pos.node(d), spec)) {
          spans.add($pos.before(d));
          on = true;
        }
      allOn &&= on;
      return false;
    });
  if (!words || !allOn) return null;
  const tr = state.tr;
  // From the last, so the ones before keep their positions.
  for (const pos of [...spans].sort((a, b) => b - a)) {
    const node = tr.doc.nodeAt(pos)!;
    if (node.attrs.rung === 3) respanOn(tr, pos, { rung: 3 - spec.rung });
    else tr.replaceWith(pos, pos + node.nodeSize, spanInner(node));
  }
  const { from, to } = state.selection;
  return tr.setSelection(
    TextSelection.create(tr.doc, tr.mapping.map(from, -1), tr.mapping.map(to)),
  );
}
