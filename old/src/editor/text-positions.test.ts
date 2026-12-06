import { describe, expect, it } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import { textWithPositions } from "./text-positions";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "inline*" },
    text: { group: "inline" },
    span: { group: "inline", inline: true, content: "text*" },
  },
});

// "ab" <span>"cd"</span> "ef": the span's edges are positions, not text.
const doc = schema.node("doc", null, [
  schema.node("paragraph", null, [
    schema.text("ab"),
    schema.node("span", null, schema.text("cd")),
    schema.text("ef"),
  ]),
]);

describe("textWithPositions", () => {
  it("gives each character's position, past enclosures' edges", () => {
    const t = textWithPositions(doc, 0, doc.content.size);
    expect(t.text).toBe("abcdef");
    expect([0, 1, 2, 3, 4, 5].map(t.pos)).toEqual([1, 2, 4, 5, 7, 8]);
  });

  it("finds the first character at or after a position", () => {
    const t = textWithPositions(doc, 0, doc.content.size);
    expect([0, 1, 3, 4, 6, 7, 9].map(t.indexAt)).toEqual([0, 0, 2, 2, 4, 4, 6]);
  });

  it("reads only [from, to)", () => {
    const t = textWithPositions(doc, 2, 5);
    expect(t.text).toBe("bc");
    expect([t.pos(0), t.pos(1)]).toEqual([2, 4]);
  });
});
