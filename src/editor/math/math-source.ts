import type { Node as ProseNode, NodeType } from "@milkdown/kit/prose/model";

/**
 * An inline formula is a node holding its Markdown as text, delimiters
 * included (`$x^2$`), the way a link holds `[text](url)`. Its source is
 * hidden behind the drawn formula while the caret is away
 * (math-preview-plugin.ts). This reads that text.
 */

const MATH_INLINE = "math_inline";

export const isInlineMath = (node: ProseNode | null | undefined): boolean =>
  node?.type.name === MATH_INLINE;

/** Closers that differ from their opener. */
const CLOSERS: Record<string, string> = {
  "\\(": "\\)",
  "\\[": "\\]",
  "$`": "`$",
};

/** The delimiters a formula written with `delimiter` opens and closes
 *  with: the same but for LaTeX's `\(...\)` and `\[...\]` and GitHub's
 *  $`...`$. */
export const mathDelims = (
  delimiter: string | undefined,
): { open: string; close: string } => {
  const open = delimiter || "$";
  return { open, close: CLOSERS[open] ?? open };
};

const delimsOf = (node: ProseNode) =>
  mathDelims(node.attrs.delimiter as string | undefined);

/** How many characters open and close the formula `node` holds; null
 *  when a delimiter of its is gone or changed. */
export function mathEnds(
  node: ProseNode,
): { open: number; close: number } | null {
  const { open, close } = delimsOf(node);
  const text = node.textContent;
  return text.length >= open.length + close.length &&
    text.startsWith(open) &&
    text.endsWith(close)
    ? { open: open.length, close: close.length }
    : null;
}

/** A pair of delimiters with nothing between: one just opened. */
export const isMathShell = (node: ProseNode | null | undefined): boolean => {
  if (!node || !isInlineMath(node)) return false;
  const ends = mathEnds(node);
  return !!ends && node.content.size === ends.open + ends.close;
};

/** The TeX an inline formula holds, without its delimiters; of a part of
 *  one (as a copy cut through it), without the delimiter it has. */
export function mathValue(node: ProseNode): string {
  const { open, close } = delimsOf(node);
  let text = node.textContent;
  const whole = mathEnds(node);
  if (whole || text.startsWith(open)) text = text.slice(open.length);
  if (whole || (text.length >= close.length && text.endsWith(close)))
    text = text.slice(0, text.length - close.length);
  return text;
}

/** `value` written as an inline formula's source. */
export const mathSource = (value: string, delimiter?: string): string => {
  const { open, close } = mathDelims(delimiter);
  return `${open}${value}${close}`;
};

/** An inline formula of `value`, its delimiters with it. */
export function makeMath(
  type: NodeType,
  value = "",
  delimiter?: string,
): ProseNode {
  return type.create(
    delimiter && delimiter !== "$" ? { delimiter } : null,
    type.schema.text(mathSource(value, delimiter)),
  );
}
