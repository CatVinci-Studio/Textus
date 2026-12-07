import { isInlineMath, mathValue } from "../math/math-source";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { isSpan, spanInner } from "./span-source";

/**
 * Inline code is a node holding its Markdown as text, backticks included
 * (`` `code` ``), the way a link holds `[text](url)`. Its backticks are
 * hidden while the caret is away (code-reveal.ts). This reads that text.
 */

export const CODE_SPAN = "md_code_span";

export const isCodeSpan = (node: ProseNode | null | undefined): boolean =>
  node?.type.name === CODE_SPAN;

/** A code span's source taken apart: how many characters open and close it
 *  (its backticks, and the one space of padding CommonMark takes off), and
 *  the code between. */
export interface CodeParts {
  open: number;
  close: number;
  value: string;
}

const ticksAt = (text: string, from: number, step: 1 | -1) => {
  let count = 0;
  for (let i = from; text[i] === "`"; i += step) count++;
  return count;
};

/** `source` as one whole code span, or null: the same run of backticks at
 *  both ends, no run of that length between, something between. */
export function codeParts(source: string): CodeParts | null {
  const fence = ticksAt(source, 0, 1);
  if (fence === 0 || source.length <= fence * 2) return null;
  if (ticksAt(source, source.length - 1, -1) !== fence) return null;
  const inner = source.slice(fence, source.length - fence);
  for (const run of inner.match(/`+/g) ?? [])
    if (run.length === fence) return null;
  // One space at each end is padding, unless it is all spaces.
  const padded = /^ [^]* $/.test(inner) && inner.trim() !== "";
  const pad = padded ? 1 : 0;
  return {
    open: fence + pad,
    close: fence + pad,
    value: inner.slice(pad, inner.length - pad),
  };
}

/** A shell: backticks and nothing else, as typing "`" opens ("``") and a
 *  second one fills ("```", a fence being typed). */
export const isCodeShell = (source: string) => /^`{2,}$/.test(source);

/** How many characters at each end of `source` are its delimiters: a
 *  shell's are one backtick each. */
export function codeEnds(source: string): { open: number; close: number } {
  const parts = codeParts(source);
  if (parts) return parts;
  if (isCodeShell(source)) return { open: 1, close: 1 };
  return { open: ticksAt(source, 0, 1), close: 0 };
}

/** The code `source` holds; a shell's is what is between its two ends. */
export function codeValue(source: string): string {
  const parts = codeParts(source);
  if (parts) return parts.value;
  if (isCodeShell(source)) return source.slice(1, -1);
  // A part of one, as a copy cut through it: without the backticks it has.
  return source.replace(/^`+|`+$/g, "");
}

/** The code a code span node holds, without its backticks. */
export const codeText = (node: ProseNode) => codeValue(node.textContent);

/** `value` written as a code span: more backticks than its longest run of
 *  them, and a space of padding where it would otherwise read differently. */
export function codeSource(value: string): string {
  let longest = 0;
  for (const run of value.match(/`+/g) ?? [])
    longest = Math.max(longest, run.length);
  const fence = "`".repeat(longest + 1);
  const pad =
    /^`|`$/.test(value) || (/^ [^]* $/.test(value) && value.trim() !== "")
      ? " "
      : "";
  return `${fence}${pad}${value}${pad}${fence}`;
}

/** A code span's source with text typed before or after it taken off:
 *  `x\`a\`` is "x" and the span. Null when no whole span is in it, or
 *  nothing is outside it. */
export function splitAroundCode(
  source: string,
): { lead: string; code: string; trail: string } | null {
  const lead = /^[^`]*/.exec(source)![0];
  const trail = /[^`]*$/.exec(source.slice(lead.length))![0];
  if (!lead && !trail) return null;
  const code = source.slice(lead.length, source.length - trail.length);
  return codeParts(code) ? { lead, code, trail } : null;
}

/** `node`'s text as it reads: each code span as its code, without its
 *  backticks, and bold and the other spans without their delimiters. */
export function textWithoutCodeFences(node: ProseNode): string {
  if (isCodeSpan(node)) return codeText(node);
  if (isInlineMath(node)) return mathValue(node);
  if (node.isText) return node.text ?? "";
  let text = "";
  (isSpan(node) ? spanInner(node) : node.content).forEach((child) => {
    text += textWithoutCodeFences(child);
  });
  return text;
}
