import { describe, expect, it } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import { locateOwnNote, locateOwnNotes } from "./own-notes";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { content: "text*", group: "block" },
    text: {},
  },
});
const doc = schema.node(
  "doc",
  null,
  ["one apple here", "two apple there", "nothing"].map((t) =>
    schema.node("paragraph", null, [schema.text(t)]),
  ),
);
const note = (anchor: string, before = "") => ({
  id: anchor + before,
  comment: "",
  anchor,
  before,
});

describe("placing a file's notes", () => {
  it("places them all in one walk as one by one: repeats told apart, the absent null", () => {
    const notes = [
      note("apple", "two "),
      note("apple", "one "),
      note("apple"),
      note("missing"),
      note("nothing"),
    ];
    const placed = locateOwnNotes(doc, notes);
    expect(placed).toEqual(notes.map((n) => locateOwnNote(doc, n)));
    // The second paragraph opens at 16, its text at 17; "two " before it.
    expect(placed[0]).toEqual({ from: 21, to: 26 });
    expect(placed[1]).toEqual({ from: 5, to: 10 });
    expect(placed[2]).toEqual({ from: 5, to: 10 });
    expect(placed[3]).toBeNull();
  });
});
