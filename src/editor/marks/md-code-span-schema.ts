import { Fragment } from "@milkdown/kit/prose/model";
import type {
  DOMOutputSpec,
  Node as ProseNode,
} from "@milkdown/kit/prose/model";
import { $nodeSchema } from "@milkdown/kit/utils";
import { CODE_SPAN, codeParts, codeSource, codeText } from "./code-source";

// Inline code is its own node type, since backtick spans are verbatim text
// with no nested formatting. It holds its source, backticks included
// (code-source.ts).
export const mdCodeSpanSchema = $nodeSchema(CODE_SPAN, () => ({
  content: "text*",
  group: "inline",
  inline: true,
  marks: "",
  code: true,
  attrs: {},
  parseDOM: [
    {
      tag: `code[data-type="${CODE_SPAN}"]`,
      preserveWhitespace: "full" as const,
      // Copied, it carries its source beside the code other apps show.
      getContent: (dom, schema) => {
        const el = dom as HTMLElement;
        const source = el.dataset.source ?? el.textContent ?? "";
        return Fragment.from(source ? schema.text(source) : []);
      },
    },
    // A bare <code> from anywhere else, but not one inside <pre>: that is a code
    // block, which would be misread as one inline span. Lower priority.
    {
      tag: "code",
      priority: 40,
      preserveWhitespace: "full" as const,
      getAttrs: (dom) =>
        (dom as HTMLElement).parentElement?.tagName === "PRE" ? false : {},
      getContent: (dom, schema) => {
        const text = (dom as HTMLElement).textContent ?? "";
        return Fragment.from(text ? schema.text(codeSource(text)) : []);
      },
    },
  ],
  toDOM: () => [
    "code",
    { "data-type": CODE_SPAN, "data-syntax": "`", class: "md-code-span" },
    0,
  ],
  parseMarkdown: {
    match: (node) => node.type === "inlineCode",
    // Added whole: the text stays unmarked while a link around it lands on the
    // node itself; closeNode would also drop the link for the text after it.
    runner: (state, node, type) => {
      const value = node.value as string | undefined;
      state.addNode(
        type,
        undefined,
        value ? [state.schema.text(codeSource(value))] : [],
      );
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === CODE_SPAN,
    runner: (state, node) => {
      // An emptied span writes nothing: two backticks read back as text.
      const text = codeText(node);
      if (text) state.addNode("inlineCode", undefined, text);
    },
  },
}));

/** Inline code on the clipboard: its code as the text other apps show,
 *  with the source for pasting back here. */
export function codeClipboardDOM(node: ProseNode): DOMOutputSpec {
  const code = document.createElement("code");
  code.dataset.type = CODE_SPAN;
  // A part of one, cut through by the copy, is code of its own.
  const source = node.textContent;
  code.dataset.source = codeParts(source) ? source : codeSource(codeText(node));
  code.className = "md-code-span";
  code.textContent = codeText(node);
  return code;
}
