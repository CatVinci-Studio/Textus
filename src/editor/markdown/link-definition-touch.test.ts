import { describe, expect, it } from "vitest";
import { Schema, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { touchesDefinition } from "./link-reveal";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { content: "inline*", group: "block" },
    link_definition: { content: "text*", inline: true, group: "inline" },
    text: { group: "inline" },
  },
});
const p = (text: string) => schema.node("paragraph", null, schema.text(text));
const definition = () =>
  schema.node("paragraph", null, [
    schema.node("link_definition", null, schema.text("[a]: b")),
  ]);

// Each step's ranges looked up in its own documents from the top.
const walked = (tr: Transaction) =>
  tr.steps.some((step, i) => {
    let hit = false;
    const inRange = (doc: ProseNode, from: number, to: number) =>
      doc.nodesBetween(from, Math.min(to, doc.content.size), (node) => {
        hit ||=
          node.isTextblock && node.firstChild?.type.name === "link_definition";
        return !hit && !node.isTextblock;
      });
    step.getMap().forEach((oldFrom, oldTo, newFrom, newTo) => {
      inRange(tr.docs[i], oldFrom, oldTo);
      inRange(tr.docs[i + 1] ?? tr.doc, newFrom, newTo);
    });
    return hit;
  });

/** Many replacements, last first, as Replace All writes them. */
function replaceAll(doc: ProseNode, write: (at: number) => ProseNode[]) {
  const tr = EditorState.create({ doc }).tr;
  for (let at = doc.content.size - 3; at > 0 && tr.steps.length < 40; at -= 4)
    tr.replaceWith(at, at + 1, write(at));
  return tr;
}

describe("touchesDefinition", () => {
  const plain = schema.node(
    "doc",
    null,
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(() => p("abcdefghijklm")),
  );

  it("tells a many-step change with no definition anywhere as the walk does", () => {
    const tr = replaceAll(plain, () => [schema.text("x")]);
    expect(tr.steps.length).toBeGreaterThan(16);
    expect(touchesDefinition(tr)).toBe(walked(tr));
    expect(touchesDefinition(tr)).toBe(false);
  });

  it("walks the steps when the document or a step holds a definition", () => {
    const held = schema.node("doc", null, [
      definition(),
      ...plain.content.content,
    ]);
    const inDoc = replaceAll(held, () => [schema.text("x")]);
    expect(touchesDefinition(inDoc)).toBe(walked(inDoc));
    const written = replaceAll(plain, (at) =>
      at < 20
        ? [schema.node("link_definition", null, schema.text("[a]: b"))]
        : [schema.text("x")],
    );
    expect(walked(written)).toBe(true);
    expect(touchesDefinition(written)).toBe(true);
  });
});
