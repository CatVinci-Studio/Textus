import { schemaCtx } from "@milkdown/kit/core";
import { tidyTablesForClipboard } from "../clipboard/table-clipboard";
import { Plugin } from "@milkdown/kit/prose/state";
import { DOMParser, DOMSerializer, Fragment } from "@milkdown/kit/prose/model";
import type {
  DOMOutputSpec,
  Node as ProseNode,
  Schema,
} from "@milkdown/kit/prose/model";
import { $nodeSchema, $prose, $remark } from "@milkdown/kit/utils";
import { linkClipboardDOM } from "../markdown/link-source";
import { CODE_SPAN, codeText, isCodeSpan } from "./code-source";
import { codeClipboardDOM } from "./md-code-span-schema";
import { delimOf, makeSpan, spanEnds, spanInner } from "./span-source";
import type {
  MarkdownNode,
  RemarkPluginRaw,
  SerializerState,
} from "@milkdown/kit/transformer";
import {
  highlightFromMarkdown,
  highlightSyntax,
  highlightToMarkdown,
} from "./highlight-syntax";
import {
  scriptsFromMarkdown,
  scriptsToMarkdown,
  subscriptSyntax,
  superscriptSyntax,
} from "./script-syntax";
import { tagsAsSubscripts } from "./sub-beside-tildes";
import type { SingleTildeMode } from "../../platform/prefs/settings-values";

// Registers "==highlighted==" with remark the way remark-math registers
// "$...$": extensions pushed onto the processor's shared `data()`.
const remarkHighlight: RemarkPluginRaw<unknown> = function (
  this: ThisParameterType<RemarkPluginRaw<unknown>>,
) {
  const data = this.data();
  const micromarkExtensions = (data.micromarkExtensions ??= []);
  const fromMarkdownExtensions = (data.fromMarkdownExtensions ??= []);
  const toMarkdownExtensions = (data.toMarkdownExtensions ??= []);
  micromarkExtensions.push(highlightSyntax());
  fromMarkdownExtensions.push(highlightFromMarkdown());
  toMarkdownExtensions.push(highlightToMarkdown());
};

export const remarkHighlightPlugin = $remark(
  "remark-highlight",
  () => remarkHighlight,
);

// "^superscript^" and, when one tilde is read as one, "~subscript~", the
// same way. Both are written back whichever reading is set.
const remarkScripts = (subscripts: boolean): RemarkPluginRaw<unknown> =>
  function (this: ThisParameterType<RemarkPluginRaw<unknown>>) {
    const data = this.data();
    (data.micromarkExtensions ??= []).push(superscriptSyntax());
    if (subscripts) data.micromarkExtensions.push(subscriptSyntax());
    (data.fromMarkdownExtensions ??= []).push(scriptsFromMarkdown());
    (data.toMarkdownExtensions ??= []).push(scriptsToMarkdown());
    // `<sub>2</sub>` against a strikethrough's tildes, as saved there.
    return subscripts
      ? (tree: unknown) => tagsAsSubscripts(tree as MdastNode)
      : undefined;
  };

/** The scripts for an editor whose `~text~` reads as `singleTilde` says. */
export const remarkScriptsPlugin = (singleTilde: SingleTildeMode) =>
  $remark("remark-scripts", () => remarkScripts(singleTilde === "subscript"));

interface MdastNode {
  type: string;
  value?: unknown;
  data?: Record<string, unknown>;
  children?: MdastNode[];
  position?: { start: { offset?: number } };
}

/**
 * How many tildes a strikethrough was written with: remark-gfm keeps no
 * count, so a Pandoc subscript `H~2~O` was saved as strikethrough `H~~2~~O`.
 * One tilde is a subscript only right after a letter or digit, around text
 * with no spaces (`H~2~O`, `CO~2~`); elsewhere `~text~` is GitHub's
 * strikethrough.
 */
const remarkStrikethroughTildes: RemarkPluginRaw<unknown> = () => {
  return (tree: unknown, file: { value: unknown }) => {
    const source = String(file.value);
    const walk = (node: MdastNode, before?: MdastNode) => {
      const start = node.position?.start.offset;
      if (node.type === "delete" && start !== undefined) {
        const tildes = source.startsWith("~~", start) ? 2 : 1;
        const subscript =
          tildes === 1 &&
          before?.type === "text" &&
          /[\p{L}\p{N}]$/u.test(String(before.value)) &&
          !/\s/.test(textOf(node));
        node.data = { ...node.data, tildes, ...(subscript && { subscript }) };
      }
      node.children?.forEach((child, i, all) => walk(child, all[i - 1]));
    };
    walk(tree as MdastNode);
  };
};

const textOf = (node: MdastNode): string =>
  typeof node.value === "string"
    ? node.value
    : (node.children ?? []).map(textOf).join("");

const tildesOf = (node: { data?: unknown }) =>
  (node.data as { tildes?: number } | undefined)?.tildes;
const subscriptOf = (node: { data?: unknown }) =>
  (node.data as { subscript?: boolean } | undefined)?.subscript === true;

export const remarkStrikethroughTildesPlugin = $remark(
  "remark-strikethrough-tildes",
  () => remarkStrikethroughTildes,
);

/** Italic written with underscores, `_text_`, recorded so it is written
 *  back with underscores rather than `*text*`. */
const remarkEmphasisUnderscores: RemarkPluginRaw<unknown> = () => {
  return (tree: unknown, file: { value: unknown }) => {
    const source = String(file.value);
    const walk = (node: MdastNode) => {
      const start = node.position?.start.offset;
      if (
        node.type === "emphasis" &&
        start !== undefined &&
        source[start] === "_"
      )
        node.data = { ...node.data, marker: "_" };
      node.children?.forEach(walk);
    };
    walk(tree as MdastNode);
  };
};

const markerOf = (node: { data?: unknown }) =>
  (node.data as { marker?: string } | undefined)?.marker;

export const remarkEmphasisUnderscoresPlugin = $remark(
  "remark-emphasis-underscores",
  () => remarkEmphasisUnderscores,
);

// A semantic tag, so an external app pasted into shows real formatting.
// Bold+italic is nested strong>em on the clipboard, as remark represents
// "***text***", but one <strong> in the editor: the browser typed outside
// an inner <em>, and ProseMirror dropped those characters.
function mdSpanDOM(node: ProseNode, forClipboard: boolean): DOMOutputSpec {
  const delim = node.attrs.delim as string;
  const rung = node.attrs.rung as number;
  const attrs = {
    "data-type": "md_span",
    "data-delim": delim,
    "data-rung": String(rung),
    ...(node.attrs.sub ? { "data-sub": "true" } : {}),
    "data-syntax": delimOf(node.attrs),
    class: "md-span",
  };
  if (delim === "~") return [node.attrs.sub ? "sub" : "del", attrs, 0];
  if (delim === "^") return ["sup", attrs, 0];
  if (delim === "=") return ["mark", attrs, 0];
  if (rung === 3)
    return forClipboard ? ["strong", attrs, ["em", 0]] : ["strong", attrs, 0];
  if (rung === 2) return ["strong", attrs, 0];
  return ["em", attrs, 0];
}

/** What a copy hands other apps: its tables tidied for them. */
class ClipboardSerializer extends DOMSerializer {
  serializeFragment(
    ...args: Parameters<DOMSerializer["serializeFragment"]>
  ): ReturnType<DOMSerializer["serializeFragment"]> {
    const out = super.serializeFragment(...args);
    tidyTablesForClipboard(out);
    return out;
  }
}

/** Copies bold+italic as strong>em, a link as an <a> with its label and a
 *  table as other apps read one; everything else as the schema renders it. */
export const mdSpanClipboardPlugin = $prose((ctx) => {
  const base = DOMSerializer.fromSchema(ctx.get(schemaCtx));
  const serializer: DOMSerializer = new ClipboardSerializer(
    {
      ...base.nodes,
      // What it holds, without the delimiters its content carries here.
      md_span: (node) => {
        const { dom, contentDOM } = DOMSerializer.renderSpec(
          document,
          mdSpanDOM(node, true),
        );
        serializer.serializeFragment(spanInner(node), {}, contentDOM);
        return dom;
      },
      [CODE_SPAN]: codeClipboardDOM,
      link: linkClipboardDOM,
    },
    base.marks,
  );
  return new Plugin({ props: { clipboardSerializer: serializer } });
});

/** What a pasted element holds, as a span's content: its delimiters added,
 *  unless it is this editor's own drawing, which has them. */
function domContent(
  schema: Schema,
  from: HTMLElement,
  attrs: { delim: string; rung: number; sub?: boolean },
): Fragment {
  const type = schema.nodes.md_span;
  const parsed = DOMParser.fromSchema(schema).parseSlice(from, {
    preserveWhitespace: true,
  }).content;
  const inline: ProseNode[] = [];
  parsed.descendants((node) => {
    if (!node.isInline) return true;
    inline.push(node);
    return false;
  });
  const content = Fragment.from(inline);
  return spanEnds(type.create(attrs, content)) !== null
    ? content
    : makeSpan(type, attrs, content).content;
}

/** A formatting tag from another app, read as the span it stands for. */
const fromTag = (
  tag: string,
  attrs: { delim: string; rung: number; sub?: boolean },
) => ({
  tag,
  priority: 40,
  getAttrs: () => attrs,
  getContent: (dom: Node, schema: Schema) =>
    domContent(schema, dom as HTMLElement, attrs),
});

// One node type for every repeated-delimiter wrapper. For "*" the rung is
// the style (1 italic, 2 bold, 3 both); for "~" how many tildes the file had;
// "=" is always rung 2; "_" is italic written `_text_`, rung 1; "^" is
// superscript, rung 1.
export const mdSpanSchema = $nodeSchema("md_span", () => ({
  content: "inline*",
  group: "inline",
  inline: true,
  attrs: {
    delim: { default: "*" },
    rung: { default: 1 },
    // One tilde written as a subscript (`H~2~O`), not struck through.
    sub: { default: false },
  },
  parseDOM: [
    {
      // Not tag-specific: toDOM picks the tag by delim/rung, and Textus's own
      // re-pasted content must match whichever it rendered as.
      tag: '[data-type="md_span"]',
      getAttrs: (dom) => ({
        delim: (dom as HTMLElement).dataset.delim || "*",
        rung: Number((dom as HTMLElement).dataset.rung) || 1,
        sub: (dom as HTMLElement).dataset.sub === "true",
      }),
      // A copied bold+italic span's inner <em> is what the rung already says:
      // read past it rather than nest an italic span inside.
      getContent: (dom, schema) => {
        const el = dom as HTMLElement;
        const inner = el.firstElementChild;
        const from =
          el.dataset.rung === "3" &&
          inner?.tagName === "EM" &&
          el.childNodes.length === 1
            ? (inner as HTMLElement)
            : el;
        return domContent(schema, from, {
          delim: el.dataset.delim || "*",
          rung: Number(el.dataset.rung) || 1,
        });
      },
    },
    // Standard tags, for formatting pasted from anywhere else. Lower priority,
    // so Textus's own data-type content resolves through its own attrs.
    fromTag("strong", { delim: "*", rung: 2 }),
    fromTag("b", { delim: "*", rung: 2 }),
    fromTag("em", { delim: "*", rung: 1 }),
    fromTag("i", { delim: "*", rung: 1 }),
    fromTag("del", { delim: "~", rung: 2 }),
    fromTag("s", { delim: "~", rung: 2 }),
    fromTag("strike", { delim: "~", rung: 2 }),
    fromTag("mark", { delim: "=", rung: 2 }),
    fromTag("sub", { delim: "~", rung: 1, sub: true }),
    fromTag("sup", { delim: "^", rung: 1 }),
  ],
  toDOM: (node) => mdSpanDOM(node, false),
  parseMarkdown: {
    match: (node) =>
      node.type === "strong" ||
      node.type === "emphasis" ||
      node.type === "delete" ||
      node.type === "mark" ||
      node.type === "superscript" ||
      node.type === "subscript",
    runner: (state, node, type) => {
      const attrs =
        node.type === "strong"
          ? { delim: "*", rung: 2 }
          : node.type === "emphasis"
            ? { delim: markerOf(node) === "_" ? "_" : "*", rung: 1 }
            : node.type === "delete"
              ? {
                  delim: "~",
                  rung: tildesOf(node) === 1 ? 1 : 2,
                  sub: subscriptOf(node),
                }
              : node.type === "superscript"
                ? { delim: "^", rung: 1 }
                : node.type === "subscript"
                  ? { delim: "~", rung: 1, sub: true }
                  : { delim: "=", rung: 2 };
      // Its delimiters are text at its two ends (span-source.ts).
      state.openNode(type, attrs);
      state.addText(delimOf(attrs));
      state.next(node.children);
      state.addText(delimOf(attrs));
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "md_span",
    runner: (state, node) => {
      const delim = node.attrs.delim as string;
      const rung = node.attrs.rung as number;
      // Spaces and line ends at the span's edges go outside it: `*Anno di *` is no
      // emphasis. An empty span writes nothing rather than a literal `**`.
      const { inner, before, after } = withoutEdgeSpaces(spanInner(node));
      if (before) state.addNode("text", undefined, before);
      const children = inner.size ? phrasing(state, inner) : [];
      if (children.length) {
        if (delim === "*" && rung === 3)
          // Bold+italic: nested strong>emphasis, as remark parses "***text***".
          state.addNode("strong", [{ type: "emphasis", children }]);
        else if (delim === "_")
          // Milkdown's emphasis handler writes the node's own marker.
          state.addNode("emphasis", children, undefined, { marker: "_" });
        else
          state.addNode(
            delim === "*"
              ? rung === 2
                ? "strong"
                : "emphasis"
              : delim === "~"
                ? "delete"
                : delim === "^"
                  ? "superscript"
                  : "mark",
            children,
            undefined,
            delim === "~" && rung === 1
              ? {
                  data: {
                    tildes: 1,
                    ...(node.attrs.sub === true && { subscript: true }),
                  },
                }
              : undefined,
          );
      }
      if (after) state.addNode("text", undefined, after);
    },
  },
}));

/** A span with no text in it, or only empty spans: written as nothing. */
function isEmptySpan(node: ProseNode): boolean {
  if (isCodeSpan(node)) return codeText(node) === "";
  if (node.type.name !== "md_span") return false;
  let empty = true;
  spanInner(node).forEach((child) => {
    empty &&= isEmptySpan(child);
  });
  return empty;
}

/** A span's content without the spaces and line ends at its two ends,
 *  and those, as text. */
function withoutEdgeSpaces(content: Fragment): {
  inner: Fragment;
  before: string;
  after: string;
} {
  const nodes: ProseNode[] = [];
  content.forEach((node) => {
    if (!isEmptySpan(node)) nodes.push(node);
  });
  const before = takeEdgeSpaces(nodes, true);
  const after = takeEdgeSpaces(nodes, false);
  return { inner: Fragment.from(nodes), before, after };
}

/** The white space at one end of `nodes`, taken off them. A span there
 *  gives up its own, or `***e** *` would read back as `*e *`. */
function takeEdgeSpaces(nodes: ProseNode[], atStart: boolean): string {
  let taken = "";
  const add = (spaces: string) => {
    taken = atStart ? taken + spaces : spaces + taken;
  };
  while (nodes.length) {
    const index = atStart ? 0 : nodes.length - 1;
    const node = nodes[index];
    if (node.type.name === "hardbreak" && node.attrs.isInline) {
      nodes.splice(index, 1);
      add("\n");
      continue;
    }
    if (node.type.name === "md_span") {
      const inner: ProseNode[] = [];
      spanInner(node).forEach((child) => {
        if (!isEmptySpan(child)) inner.push(child);
      });
      add(takeEdgeSpaces(inner, atStart));
      if (inner.length) {
        nodes[index] = makeSpan(node.type, node.attrs, Fragment.from(inner));
        break;
      }
      nodes.splice(index, 1);
      continue;
    }
    if (!node.isText) break;
    const text = node.text!;
    const spaces = (atStart ? /^[ \t]*/ : /[ \t]*$/).exec(text)![0];
    const rest = atStart
      ? text.slice(spaces.length)
      : text.slice(0, text.length - spaces.length);
    add(spaces);
    if (rest) {
      nodes[index] = node.type.schema.text(rest, node.marks);
      break;
    }
    nodes.splice(index, 1);
  }
  return taken;
}

/**
 * A span's content as mdast, from a serializer of its own: Milkdown closes
 * a link mark at a span's content end, writing `[a](u) **[b](u)** [c](u)`.
 * Written apart, the content can't close what is open around the span.
 */
function phrasing(state: SerializerState, content: Fragment): MarkdownNode[] {
  const Serializer = state.constructor as new (
    schema: SerializerState["schema"],
  ) => SerializerState;
  const own = new Serializer(state.schema);
  own.openNode("paragraph").next(content);
  return (own.build().children ?? []) as MarkdownNode[];
}
