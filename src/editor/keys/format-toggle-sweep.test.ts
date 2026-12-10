// @vitest-environment jsdom
// Every selection in documents where styles cross and nest, with Bold,
// Italic, Highlight and Strikethrough: each press changes something; the
// selection's words end up all in the style or all out of it; no other
// style moves; the text stays; and what is saved reads back the same.
import { describe, expect, it } from "vitest";
import { editorViewCtx, parserCtx, serializerCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { createTestEditor } from "../editor-test-kit";
import {
  codeEnds,
  isCodeSpan,
  textWithoutCodeFences,
} from "../marks/code-source";
import { wordsIn } from "../marks/span-source";

const DOCS = [
  "a **bc** de\n",
  "a *bc* de\n",
  "a ***bc*** de\n",
  "a **b *c* d** e\n",
  "a *b **c** d* e\n",
  "a **bc** *de* f\n",
  "a ==bc== **de** f\n",
  "a ~~bc~~ *de* f\n",
  "a ==b **c** d== e\n",
  "a `bc` **d** e\n",
  "a $m$ *b* c\n",
  "a **bc**\n\nd *ef* g\n",
  "a ==b **c *d* e** f== g\n",
  "a ~~b *c*~~ **d** e\n",
  "a [bc](u) *d* e\n",
  "a H~2~O *b* c\n",
  "a x^2^ *b* c\n",
  "~~a H<sub>2</sub>~~ b\n",
  "**开头**后续文字\n",
  "前面*斜体*中间**加粗**后面\n",
  "# a **bc** d\n",
  "- a **bc**\n- d *e* f\n",
  "> a *bc*\n>\n> **d** e\n",
  "***ab*** **cd** *ef*\n",
  "a **b** **c** d\n",
];
const KEYS = [
  { name: "B", init: { key: "b", ctrlKey: true }, style: "B" },
  { name: "I", init: { key: "i", ctrlKey: true }, style: "I" },
  { name: "H", init: { key: "h", ctrlKey: true, shiftKey: true }, style: "H" },
  {
    name: "S",
    init: { key: "~", code: "Backquote", ctrlKey: true, shiftKey: true },
    style: "S",
  },
];

/** Each text character's position, its styles, and whether it is in code,
 *  maths, a link's source or a sub- or superscript, which no style goes in. */
function chars(doc: ProseNode) {
  const out: {
    pos: number;
    ch: string;
    styles: Set<string>;
    verbatim: boolean;
  }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText) return true;
    const $p = doc.resolve(pos);
    const styles = new Set<string>();
    let verbatim = false;
    for (let d = $p.depth; d > 0; d--) {
      const n = $p.node(d);
      if (n.type.name === "md_span") {
        const { delim, rung } = n.attrs;
        if (delim === "*") {
          if (rung & 1) styles.add("I");
          if (rung >= 2) styles.add("B");
        }
        if (delim === "=" && rung === 2) styles.add("H");
        if (delim === "~" && rung === 2) styles.add("S");
      }
      if (
        n.type.spec.code ||
        (n.type.name !== "md_span" && n.isInline) ||
        n.attrs.sub === true ||
        n.attrs.delim === "^"
      )
        verbatim = true;
    }
    // Its words: not a span's delimiters or code's backticks.
    const [first, last] = isCodeSpan($p.parent)
      ? [
          codeEnds(node.text!).open,
          node.text!.length - codeEnds(node.text!).close,
        ]
      : wordsIn($p.parent, node);
    for (let i = first; i < last; i++)
      out.push({ pos: pos + i, ch: node.text![i], styles, verbatim });
    return false;
  });
  return out;
}

describe("formatting toggled over every selection", () => {
  it("applies or takes off, and saves what reads back", async () => {
    const problems: string[] = [];
    for (const md of DOCS) {
      const editor = await createTestEditor(md);
      await editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const serialize = ctx.get(serializerCtx);
        const parse = ctx.get(parserCtx);
        const initial = view.state;
        const max = initial.doc.content.size;
        for (let from = 0; from <= max; from++)
          for (let to = from + 1; to <= max; to++)
            for (const k of KEYS) {
              view.updateState(initial);
              let sel;
              try {
                sel = TextSelection.create(initial.doc, from, to);
              } catch {
                continue;
              }
              if (
                !sel.$from.parent.inlineContent ||
                !sel.$to.parent.inlineContent
              )
                continue;
              view.dispatch(initial.tr.setSelection(sel));
              const before = chars(view.state.doc);
              const picked = before.filter(
                (c) =>
                  c.pos >= from && c.pos < to && c.ch.trim() && !c.verbatim,
              );
              if (picked.length === 0) continue;
              const event = new KeyboardEvent("keydown", k.init);
              view.someProp("handleKeyDown", (f) => f(view, event));
              const doc = view.state.doc;
              const saved = serialize(doc);
              const tag = `${JSON.stringify(md)} ${from}-${to} "${initial.doc.textBetween(from, to, "|")}" ${k.name}`;
              if (
                textWithoutCodeFences(doc) !==
                textWithoutCodeFences(initial.doc)
              ) {
                problems.push(
                  `${tag}: text changed -> ${JSON.stringify(saved)}`,
                );
                continue;
              }
              const again = serialize(parse(saved));
              if (again !== saved)
                problems.push(
                  `${tag}: unstable ${JSON.stringify(saved)} -> ${JSON.stringify(again)}`,
                );
              const after = chars(doc);
              const at = new Map(after.map((c, i) => [i, c]));
              const pickedIdx = before
                .map((c, i) => [c, i] as const)
                .filter(([c]) => picked.includes(c))
                .map(([, i]) => i);
              const has = pickedIdx.map((i) => at.get(i)!.styles.has(k.style));
              const allOn = has.every(Boolean),
                allOff = has.every((h) => !h);
              if (doc.eq(initial.doc))
                problems.push(`${tag}: nothing happened`);
              else if (!allOn && !allOff)
                problems.push(`${tag}: mixed -> ${JSON.stringify(saved)}`);
              // Other styles kept everywhere.
              before.forEach((c, i) => {
                const a = at.get(i)!;
                for (const s of ["B", "I", "H", "S"])
                  if (s !== k.style && c.styles.has(s) !== a.styles.has(s)) {
                    problems.push(
                      `${tag}: ${s} changed on "${c.ch}" -> ${JSON.stringify(saved)}`,
                    );
                    return;
                  }
              });
            }
      });
      await editor.destroy();
    }
    expect(problems).toEqual([]);
  }, 120_000);
});
