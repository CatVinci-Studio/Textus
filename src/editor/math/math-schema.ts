import { $nodeSchema, $remark, $inputRule } from "@milkdown/kit/utils";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import { Fragment } from "@milkdown/kit/prose/model";
import {
  isInlineMath,
  makeMath,
  mathDelims,
  mathSource,
  mathValue,
} from "./math-source";
import type { RemarkPluginRaw } from "@milkdown/kit/transformer";
import type { Root } from "mdast";
import remarkMath from "remark-math";
import { unescapeCellPipes } from "../tables/cell-pipes";
import {
  displayLatexBlocks,
  latexMathFromMarkdown,
  latexMathSyntax,
} from "./latex-math-syntax";
import { looseMathFlow } from "./loose-math-flow";
import { dollarMathSyntax } from "./dollar-math-syntax";
import {
  backtickMathFromMarkdown,
  backtickMathSyntax,
} from "./backtick-math-syntax";

interface MdastNode {
  type: string;
  value?: string;
  data?: Record<string, unknown>;
  children?: MdastNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

/**
 * Records a formula's dollar count as `data.mathDelimiter` when it is more
 * than one: mdast writes the fewest that work, so `$$x$$` saved as `$x$`.
 */
function recordDollarRuns(tree: MdastNode, source: string): void {
  const walk = (node: MdastNode) => {
    if (node.type === "inlineMath") {
      const start = node.position?.start.offset;
      const run = start === undefined ? "" : /^\$+/.exec(source.slice(start));
      if (run && run[0].length > 1)
        node.data = { ...node.data, mathDelimiter: run[0] };
    }
    node.children?.forEach(walk);
  };
  walk(tree);
}

/**
 * In a table, GFM needs every "|" written `\|`, and the formula reads its
 * escape: `$|x|$` would end the cell. The node holds the plain bar, so
 * KaTeX draws one bar, not ‖; saving writes `\|` again.
 */
function unescapeTablePipes(node: MdastNode, inTable = false): void {
  if (inTable && node.type === "inlineMath" && node.value)
    node.value = unescapeCellPipes(node.value);
  const table = inTable || node.type === "table";
  node.children?.forEach((child) => unescapeTablePipes(child, table));
}

/** The delimiter a math node was read with, or null for the default. */
const delimiterOf = (node: { data?: unknown }) =>
  (node.data as { mathDelimiter?: string } | undefined)?.mathDelimiter ?? null;

function remarkMathWithPandocDollars(
  this: ThisParameterType<RemarkPluginRaw<unknown>>,
  ...args: Parameters<typeof remarkMath>
) {
  remarkMath.apply(this, args);
  const data = this.data();
  (data.micromarkExtensions ??= []).push(
    latexMathSyntax(),
    looseMathFlow(),
    dollarMathSyntax(),
    backtickMathSyntax(),
  );
  (data.fromMarkdownExtensions ??= []).push(
    latexMathFromMarkdown(),
    backtickMathFromMarkdown(),
  );
  return (root: Root, file: { value: unknown }) => {
    const tree = root as MdastNode;
    recordDollarRuns(tree, String(file.value));
    unescapeTablePipes(tree);
    displayLatexBlocks(tree);
  };
}

export const remarkMathPlugin = $remark(
  "remark-math",
  () => remarkMathWithPandocDollars,
);

export const mathInlineSchema = $nodeSchema("math_inline", () => ({
  content: "text*",
  group: "inline",
  inline: true,
  marks: "",
  // As written in the file: "$" (all the editor makes), "$$", GitHub's
  // "$`", or LaTeX's `\(` or `\[`.
  attrs: { delimiter: { default: "$", validate: "string" } },
  parseDOM: [
    {
      tag: 'span[data-type="math_inline"]',
      getAttrs: (dom) => ({
        delimiter: (dom as HTMLElement).dataset.delimiter || "$",
      }),
      // Its source; a formula copied from a version that kept the TeX
      // alone is given its delimiters.
      getContent: (dom, schema) => {
        const el = dom as HTMLElement;
        const { open, close } = mathDelims(el.dataset.delimiter);
        const text = el.textContent ?? "";
        const whole =
          text.length >= open.length + close.length &&
          text.startsWith(open) &&
          text.endsWith(close);
        return Fragment.from(
          schema.text(whole ? text : `${open}${text}${close}`),
        );
      },
    },
  ],
  toDOM: (node) => [
    "span",
    {
      "data-type": "math_inline",
      class: "math-inline",
      ...(node.attrs.delimiter === "$"
        ? {}
        : { "data-delimiter": node.attrs.delimiter as string }),
    },
    0,
  ],
  parseMarkdown: {
    match: (node) => node.type === "inlineMath",
    // Added whole, like inline code: closeNode would drop a surrounding link
    // for the text after the formula.
    runner: (state, node, type) => {
      const value = node.value as string | undefined;
      const delimiter = delimiterOf(node);
      state.addNode(type, delimiter ? { delimiter } : undefined, [
        state.schema.text(mathSource(value ?? "", delimiter ?? undefined)),
      ]);
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "math_inline",
    runner: (state, node) => {
      const delimiter = node.attrs.delimiter as string;
      state.addNode(
        "inlineMath",
        undefined,
        mathValue(node),
        delimiter === "$" ? undefined : { data: { mathDelimiter: delimiter } },
      );
    },
  },
}));

export const mathBlockSchema = $nodeSchema("math_block", () => ({
  content: "text*",
  group: "block",
  marks: "",
  code: true,
  defining: true,
  // "$$" or `\[`, and for `\[` whether it shared one line with its formula.
  attrs: {
    delimiter: { default: "$$", validate: "string" },
    oneLine: { default: false, validate: "boolean" },
  },
  parseDOM: [
    {
      tag: 'div[data-type="math_block"]',
      preserveWhitespace: "full",
      getAttrs: (dom) => ({
        delimiter: (dom as HTMLElement).dataset.delimiter || "$$",
        oneLine: (dom as HTMLElement).dataset.oneLine === "true",
      }),
    },
  ],
  // Wrapped in an outer div so the revealed state, which decorates the
  // node's outermost DOM, gets its own panel styling.
  toDOM: (node) => [
    "div",
    { class: "math-block-wrapper" },
    [
      "div",
      {
        "data-type": "math_block",
        class: "math-block",
        ...(node.attrs.delimiter === "$$"
          ? {}
          : {
              "data-delimiter": node.attrs.delimiter as string,
              "data-one-line": String(node.attrs.oneLine),
            }),
      },
      0,
    ],
  ],
  parseMarkdown: {
    match: (node) => node.type === "math",
    runner: (state, node, type) => {
      const delimiter = delimiterOf(node);
      state.openNode(
        type,
        delimiter
          ? {
              delimiter,
              oneLine: Boolean(
                (node.data as { oneLine?: boolean } | undefined)?.oneLine,
              ),
            }
          : undefined,
      );
      if (node.value) state.addText(node.value as string);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "math_block",
    runner: (state, node) => {
      const delimiter = node.attrs.delimiter as string;
      state.addNode(
        "math",
        undefined,
        node.content.firstChild?.text || "",
        delimiter === "$$"
          ? undefined
          : {
              data: {
                mathDelimiter: delimiter,
                oneLine: node.attrs.oneLine as boolean,
              },
            },
      );
    },
  },
}));

// Fallback for "$formula$" arriving in one insertion (a paste); typing goes
// through the "$" autopair and never reaches this rule.
export const mathInlineInputRule = $inputRule(
  (ctx) =>
    new InputRule(
      /(?<!\$)\$([^$\s](?:[^$]*[^$\s])?)\$$/,
      (state, match, start, end) => {
        const value = match[1];
        // In a formula the dollars are its own source.
        if (!value || isInlineMath(state.doc.resolve(start).parent))
          return null;
        const type = mathInlineSchema.type(ctx);
        return state.tr.replaceWith(start, end, makeMath(type, value));
      },
    ),
);
