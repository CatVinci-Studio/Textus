import { describe, expect, it } from "vitest";
import { Schema, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { EditorState, TextSelection } from "@milkdown/kit/prose/state";
import { documentFacts } from "./document-facts";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "text*" },
    heading: {
      group: "block",
      content: "text*",
      attrs: { level: { default: 1 } },
    },
    text: {},
  },
});

const h = (level: number, text: string) =>
  schema.node("heading", { level }, schema.text(text));
const p = (text: string) => schema.node("paragraph", null, schema.text(text));

/** The facts with the caret in the paragraph saying `at`. */
function factsAt(doc: ProseNode, at: string) {
  let pos = -1;
  doc.descendants((node, offset) => {
    if (node.type.name === "paragraph" && node.textContent === at)
      pos = offset + 1;
  });
  return documentFacts(
    EditorState.create({ doc, selection: TextSelection.create(doc, pos) }),
  );
}

describe("what the AI's buttons know of the document", () => {
  const doc = schema.node("doc", null, [
    p("intro"),
    h(1, "A"),
    p("a"),
    h(2, "B"),
    p("b"),
    h(1, "C"),
    p("c"),
  ]);

  it("takes the caret's section: its heading to the next at its level or above", () => {
    expect(factsAt(doc, "a").section).toBe("A");
    expect(factsAt(doc, "b").section).toBe("B");
    // Under # C, after ## B: B's section ended at C.
    expect(factsAt(doc, "c").section).toBe("C");
    expect(factsAt(doc, "intro").section).toBeNull();
  });

  it("counts the text and sees the headings", () => {
    expect(factsAt(doc, "a")).toMatchObject({ units: 11, headings: true });
    const plain = schema.node("doc", null, [p("写作")]);
    expect(factsAt(plain, "写作")).toMatchObject({
      units: 6,
      headings: false,
    });
  });
});
