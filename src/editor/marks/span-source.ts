import { isInlineMath, mathEnds } from "../math/math-source";
import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import type { Transform } from "@milkdown/kit/prose/transform";

/**
 * Bold, italic, strikethrough, highlight, sub- and superscript are one node
 * (`md_span`) that holds its Markdown: its delimiters are text at the two
 * ends of its content (`**bold**`), the way a link holds `[text](url)`. They
 * are hidden while the caret is away (span-reveal.ts). This reads and
 * writes that content.
 */

const SPAN = "md_span";

export const isSpan = (node: ProseNode | null | undefined): boolean =>
  node?.type.name === SPAN;

export interface SpanAttrs {
  delim?: string;
  rung?: number;
  sub?: boolean;
}

/** The delimiter a span of these attrs is written with, at either end. */
export const delimOf = (attrs: SpanAttrs): string =>
  (attrs.delim ?? "*").repeat(attrs.rung ?? 1);

const edgeText = (node: ProseNode, end: "first" | "last") => {
  const child = end === "first" ? node.firstChild : node.lastChild;
  return child?.isText ? (child.text ?? "") : "";
};

/**
 * How long a span's delimiter is, when it holds one whole at each end;
 * null when one was edited away (the span is then text, span-normalize.ts)
 * or it is a part cut out of one.
 */
export function spanEnds(node: ProseNode): number | null {
  const delim = delimOf(node.attrs as SpanAttrs);
  const size = delim.length;
  if (!edgeText(node, "first").startsWith(delim)) return null;
  if (!edgeText(node, "last").endsWith(delim)) return null;
  // One text for both ends: room for both.
  if (node.childCount === 1 && node.content.size < size * 2) return null;
  return size;
}

/** A span with its two delimiters and nothing between. */
export const isSpanShell = (node: ProseNode): boolean =>
  node.content.size === delimOf(node.attrs as SpanAttrs).length * 2 &&
  spanEnds(node) !== null;

/** What a span holds between its delimiters. A part cut out of one (a
 *  copy, a slice) gives up the delimiter it still has. */
export function spanInner(node: ProseNode): Fragment {
  const delim = delimOf(node.attrs as SpanAttrs);
  let { content } = node;
  const whole = spanEnds(node) !== null;
  if (whole || edgeText(node, "first").startsWith(delim))
    content = content.cut(delim.length);
  if (whole || (content.size >= delim.length && endsWith(content, delim)))
    content = content.cut(0, content.size - delim.length);
  return content;
}

const endsWith = (content: Fragment, text: string) =>
  !!content.lastChild?.isText && (content.lastChild.text ?? "").endsWith(text);

/** `inner` as a span's content: its delimiters put at the two ends. */
function spanContent(
  node: { type: ProseNode["type"] },
  attrs: SpanAttrs,
  inner?: Fragment | ProseNode | null,
): Fragment {
  const text = node.type.schema.text(delimOf(attrs));
  return Fragment.from(text)
    .append(Fragment.from(inner ?? undefined))
    .append(Fragment.from(text));
}

/** A span of `attrs` around `inner`, its delimiters with it. */
export function makeSpan(
  type: ProseNode["type"],
  attrs: SpanAttrs,
  inner?: Fragment | ProseNode | null,
): ProseNode {
  return type.create(attrs, spanContent({ type }, attrs, inner));
}

/** From a span's start to where what it holds starts: past its edge and
 *  its opening delimiter. */
export const innerStart = (node: ProseNode): number =>
  1 + delimOf(node.attrs as SpanAttrs).length;

/** Where what the span at `pos` holds starts and ends in the document:
 *  between its delimiters. */
export function innerRange(
  node: ProseNode,
  pos: number,
): { from: number; to: number } {
  const size = delimOf(node.attrs as SpanAttrs).length;
  return { from: pos + 1 + size, to: pos + node.nodeSize - 1 - size };
}

type Resolved = ReturnType<ProseNode["resolve"]>;

/** `$pos` in a span, at or before where what it holds starts: in or right
 *  after its opening delimiter. */
export const atSpanStart = ($pos: Resolved): boolean =>
  isSpan($pos.parent) &&
  $pos.pos <= innerRange($pos.parent, $pos.before()).from;

/** `$pos` in a span, at or after where what it holds ends. */
export const atSpanEnd = ($pos: Resolved): boolean =>
  isSpan($pos.parent) && $pos.pos >= innerRange($pos.parent, $pos.before()).to;

/** `pos`, moved out of a delimiter it is in to the edge of what its span
 *  holds: a selection never takes half a delimiter. */
export function clampToInner(doc: ProseNode, pos: number): number {
  const $pos = doc.resolve(pos);
  if (!isSpan($pos.parent)) return pos;
  const { from, to } = innerRange($pos.parent, $pos.before());
  return Math.max(from, Math.min(to, pos));
}

/** The part of the text node `child` of `parent` that is words: all of it,
 *  but a span's or an inline formula's delimiters. Offsets in its text. */
export function wordsIn(parent: ProseNode, child: ProseNode): [number, number] {
  const length = child.text?.length ?? 0;
  // A formula's TeX, without its dollars.
  const math = isInlineMath(parent) ? mathEnds(parent) : null;
  if (math) return [math.open, length - math.close];
  if (!isSpan(parent) || spanEnds(parent) === null) return [0, length];
  const size = delimOf(parent.attrs as SpanAttrs).length;
  return [
    child === parent.firstChild ? size : 0,
    length - (child === parent.lastChild ? size : 0),
  ];
}

/**
 * The span at `pos` in `tr`'s document given `attrs`, its delimiters
 * rewritten to match, as edits of those alone: places in what it holds,
 * a selection among them, stay where they are.
 */
export function respanOn<T extends Transform>(
  tr: T,
  pos: number,
  attrs: SpanAttrs,
): T {
  const node = tr.doc.nodeAt(pos);
  if (!node || !isSpan(node)) return tr;
  const next = { ...node.attrs, ...attrs };
  const size = delimOf(node.attrs as SpanAttrs).length;
  const end = pos + node.nodeSize;
  const text = node.type.schema.text(delimOf(next));
  tr.replaceWith(end - 1 - size, end - 1, text);
  tr.replaceWith(pos + 1, pos + 1 + size, text);
  tr.setNodeMarkup(pos, undefined, next);
  return tr;
}

/**
 * A caret between a span's delimiter and that of a span of the same
 * delimiter right inside it: the place just inside the inner one's
 * delimiter, where what is typed joins its words. Null elsewhere. Written
 * between the two, the text would close the outer span at once
 * (`**x**bold****`).
 */
export function intoSameSpan(doc: ProseNode, pos: number): number | null {
  let at = pos;
  let moved = false;
  for (;;) {
    const $pos = doc.resolve(at);
    const outer = $pos.parent;
    if (!isSpan(outer) || spanEnds(outer) === null) break;
    const held = innerRange(outer, $pos.before());
    const same = (node: ProseNode | null | undefined) =>
      !!node &&
      isSpan(node) &&
      spanEnds(node) !== null &&
      delimOf(node.attrs as SpanAttrs) === delimOf(outer.attrs as SpanAttrs);
    if (at === held.from && same($pos.nodeAfter))
      at = innerRange($pos.nodeAfter!, at).from;
    else if (at === held.to && same($pos.nodeBefore))
      at = innerRange($pos.nodeBefore!, at - $pos.nodeBefore!.nodeSize).to;
    else break;
    moved = true;
  }
  return moved ? at : null;
}
