import { describe, expect, it } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import { nodesBetween } from "./top-level-blocks";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { content: "text*", group: "block" },
    quote: { content: "block+", group: "block" },
    text: {},
  },
});

describe("nodesBetween", () => {
  it("meets the nodes ProseMirror's walk meets, in its order, for every range", () => {
    const p = (text: string) =>
      schema.node("paragraph", null, text ? [schema.text(text)] : []);
    const doc = schema.node("doc", null, [
      p("one"),
      schema.node("quote", null, [p("in"), p("")]),
      p(""),
      p("two"),
    ]);
    const size = doc.content.size;
    const seen = (
      walk: (f: (n: typeof doc, pos: number) => boolean) => void,
    ) => {
      const out: string[] = [];
      walk((node, pos) => {
        out.push(`${node.type.name}@${pos}`);
        // Into everything but the second paragraph of the quote.
        return pos !== 10;
      });
      return out;
    };
    for (let from = 0; from <= size; from++)
      for (let to = from; to <= size; to++)
        expect(seen((f) => nodesBetween(doc, from, to, f))).toEqual(
          seen((f) => doc.nodesBetween(from, to, f)),
        );
  });
});
