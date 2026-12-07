import { describe, expect, it } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import { foundNear } from "./search-landing";

const schema = new Schema({
  nodes: {
    doc: { content: "paragraph+" },
    paragraph: { content: "inline*" },
    md_span: { content: "inline*", inline: true, group: "inline" },
    text: { group: "inline" },
  },
});
// One paragraph of two lines (a soft break), the words on each.
const doc = schema.node("doc", null, [
  schema.node("paragraph", null, schema.text("first")),
  schema.node("paragraph", null, [
    schema.text("a zebra here\nand a "),
    schema.node("md_span", null, schema.text("Zebra")),
    schema.text(" there"),
  ]),
]);
const text = (r: { from: number; to: number } | null) =>
  r && doc.textBetween(r.from, r.to);

describe("where a folder search's hit lands", () => {
  it("is the line's own occurrence, ignoring case, across an enclosure", () => {
    const end = doc.content.size - 1;
    const found = foundNear(doc, end, "zebra");
    expect(text(found)).toBe("Zebra");
    // The first line's end: the first occurrence.
    const firstLine = doc.child(0).nodeSize + 1 + "a zebra here".length;
    expect(text(foundNear(doc, firstLine, "ZEBRA"))).toBe("zebra");
    expect(foundNear(doc, firstLine, "zebra")!.from).toBeLessThan(found!.from);
  });

  it("is nothing where the block doesn't hold the words", () => {
    expect(foundNear(doc, 2, "zebra")).toBeNull();
    expect(foundNear(doc, 2, "  ")).toBeNull();
  });
});
