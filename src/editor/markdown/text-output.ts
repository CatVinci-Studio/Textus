import { eachLine } from "../../platform/utils/markdown-lines";
import {
  defaultHandlers,
  type Handle,
  type State,
} from "mdast-util-to-markdown";
import type { MathData, Phrasing } from "./span-output";

/** Plain text and line breaks written back so they read the same. */

/**
 * A callout's marker opening a quote (`> [!NOTE]`, any type word, with
 * Obsidian's fold sign) is written as typed: remark escapes the bracket,
 * which GitHub and Obsidian then no longer read as a callout.
 */
const ALERT_MARKER = /^\\(\[![A-Za-z]+\])/;

export function keepAlertMarker(text: Handle): Handle {
  return (node, parent, state, info) => {
    const out = text(node, parent, state, info);
    const opensQuote =
      parent?.type === "paragraph" &&
      parent.children[0] === node &&
      state.stack.includes("blockquote");
    return opensQuote ? out.replace(ALERT_MARKER, "$1") : out;
  };
}

/**
 * Obsidian's and Pandoc's inline footnote `^[note]` is written as typed:
 * remark escapes every "[", and `^\[note]` is a footnote nowhere. Not
 * where the brackets would read back as a link.
 */
const INLINE_FOOTNOTE = /\^\\\[([^\]\n]*)\](?![([:])/g;

export function keepInlineFootnote(text: Handle): Handle {
  return (node, parent, state, info) =>
    text(node, parent, state, info).replace(INLINE_FOOTNOTE, "^[$1]");
}

/**
 * Text ending in a space is escaped like any other: Milkdown returns it
 * as is, so `# bar ` at a line's start became a heading on reopening. The
 * space itself is still kept.
 */
export function escapingBeforeSpaces(text: Handle): Handle {
  return (node, parent, state, info) => {
    const value = node.value;
    const body = value.replace(/\s+$/, "");
    if (body === value || /[*_\\]/.test(value))
      return text(node, parent, state, info);
    const spaces = value.slice(body.length);
    if (body)
      return state.safe(body, { ...info, after: spaces, encode: [] }) + spaces;
    // Spaces alone at a line's start with more after them are encoded: a tab
    // there opens indented code.
    const lineStart = !info.before || /[\r\n]$/.test(info.before);
    const more = info.after !== undefined && !/^[\r\n]?$/.test(info.after);
    return lineStart && more && !/[\r\n]/.test(spaces)
      ? state.safe(spaces, { ...info, encode: [] })
      : spaces;
  };
}

/** Per serialization: the escaped openers, `\\[` and `\\(`, written so far. */
const openEscapes = new WeakMap<State, Set<string>>();
const OPENERS: Record<string, string> = { "]": "[", ")": "(" };
const REFERENCES: Record<string, string> = {
  "]": "&#93;",
  ")": "&#41;",
};

/** Text nodes with a LaTeX-bracket formula after them in their block, by
 *  its opening bracket. */
const latexAhead = new WeakMap<Phrasing, Set<string>>();
const PHRASING_BLOCKS = new Set(["paragraph", "heading", "tableCell"]);

export function markLatexAhead(node: Phrasing): void {
  if (!PHRASING_BLOCKS.has(node.type)) {
    node.children?.forEach(markLatexAhead);
    return;
  }
  const leaves: Phrasing[] = [];
  const walk = (child: Phrasing) => {
    if (child.children) child.children.forEach(walk);
    else leaves.push(child);
  };
  walk(node);
  const ahead = new Set<string>();
  for (const leaf of leaves.reverse()) {
    const delimiter =
      leaf.type === "inlineMath"
        ? (leaf.data as MathData)?.mathDelimiter
        : undefined;
    if (delimiter?.startsWith("\\")) ahead.add(delimiter.charAt(1));
    else if (leaf.type === "text" && ahead.size)
      latexAhead.set(leaf, new Set(ahead));
  }
}

/**
 * Brackets escaped as text never pair into LaTeX math: Textus reads `\\[`
 * `\\]` as maths, and remark escapes a link text's `[b]`. An escaped closer
 * after an escaped opener, or an escaped opener with a LaTeX formula after
 * it, is written as a character reference instead.
 */
export function withoutLatexPairs(text: Handle): Handle {
  return (node, parent, state, info) => {
    const out = text(node, parent, state, info);
    if (!out.includes("\\")) return out;
    let open = openEscapes.get(state);
    if (!open) openEscapes.set(state, (open = new Set()));
    const opened = open;
    return out.replace(/\\([\s\S])/g, (escape, char: string) => {
      if (char === "[" || char === "(") {
        if (latexAhead.get(node as Phrasing)?.has(char))
          return char === "[" ? "&#91;" : "&#40;";
        opened.add(char);
      } else if (OPENERS[char] && opened.has(OPENERS[char]))
        return REFERENCES[char];
      return escape;
    });
  };
}

/**
 * A paragraph's soft breaks as Markdown can hold them: one at a time and not
 * at its ends. Two in a row would write a blank line and split it.
 */
export function withSingleLineEnds(text: Handle): Handle {
  return (node, parent, state, info) => {
    const siblings = (parent?.children ?? []) as Phrasing[];
    const index = siblings.indexOf(node);
    // Each soft break is a text node of its own.
    const previous = siblings[index - 1];
    let value = node.value.replace(/\n[ \t]*(?:\n[ \t]*)+/g, "\n");
    if (
      index === 0 ||
      (previous?.type === "text" && /\n[ \t]*$/.test(previous.value ?? ""))
    )
      value = value.replace(/^\n+/, "");
    if (index === siblings.length - 1) value = value.replace(/\n+$/, "");
    // In place: the handlers inside find the node among its siblings.
    node.value = value;
    return text(node, parent, state, info);
  };
}

/**
 * A hard line break as Markdown can hold it: nothing at a paragraph's end
 * (`\\` there is a literal backslash), the backslash alone before a line end
 * already in the text, and `<br>` in a table cell.
 */
export const hardBreak: Handle = (node, parent, state, info) => {
  const siblings = (parent?.children ?? []) as {
    type: string;
    value?: string;
  }[];
  const rest = siblings.slice(siblings.indexOf(node as never) + 1);
  if (
    rest.every(
      (next) =>
        next.type === "break" ||
        (next.type === "text" && !/[^\s]/.test(next.value ?? "")),
    )
  )
    return "";
  // A table row is one line: a break in a cell is written as `<br>`.
  if (state.stack.includes("tableCell")) return "<br>";
  const out = defaultHandlers.break(node, parent, state, info);
  return rest[0]?.type === "text" && rest[0].value?.startsWith("\n")
    ? out.replace(/\n$/, "")
    : out;
};

/** A hard break as two spaces at the line's end, for a document written
 *  that way. After text only: spaces opening a line are nothing. */
export const hardBreakAsSpaces: Handle = (node, parent, state, info) => {
  const out = hardBreak(node, parent, state, info);
  const siblings = (parent?.children ?? []) as Phrasing[];
  const before = siblings.slice(0, siblings.indexOf(node as Phrasing));
  const afterText = before.some(
    (child) => child.type !== "break" && !/^\s*$/.test(child.value ?? "x"),
  );
  return afterText && /[^\s]$/.test(info.before)
    ? out.replace(/^\\\n/, "  \n")
    : out;
};

/**
 * How the document's own hard breaks are written, by majority, so an edit
 * doesn't rewrite them. Lines inside fenced code don't count.
 */
export function documentBreaks(markdown: string): "backslash" | "spaces" {
  let spaces = 0;
  let backslashes = 0;
  const lines = markdown.split(/\r?\n/);
  eachLine(
    lines.join("\n"),
    (line, i, code) => {
      if (code || !lines[i + 1]?.trim() || !line.trim()) return;
      if (/\S {2,}$/.test(line)) spaces++;
      else if (/(^|[^\\])(\\\\)*\\$/.test(line)) backslashes++;
    },
    { frontMatter: true },
  );
  return spaces > backslashes ? "spaces" : "backslash";
}

/**
 * How wide a table cell's text is in a monospaced editor, for padding
 * columns: CJK, full-width forms and most emoji take two.
 */
export function displayWidth(text: string): number {
  let width = 0;
  // By what the eye sees as one character: a joined emoji family, or a
  // heart with its emoji selector, is one wide character.
  for (const { segment } of graphemes.segment(text)) {
    const code = segment.codePointAt(0)!;
    width += isWide(code) || /\u200d|\ufe0f/.test(segment) ? 2 : 1;
  }
  return width;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3041 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xa000 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1f64f) ||
    (code >= 0x1f900 && code <= 0x1f9ff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  );
}
