import { describe, expect, it } from "vitest";
import { blockHunks } from "./block-hunks";
import { placesChanged, revisionProposals } from "./file-revisions";

describe("blockHunks", () => {
  it("finds the blocks changed, added and removed, the rest kept", () => {
    expect(blockHunks(["a", "b", "c"], ["a", "b", "c"])).toEqual([]);
    // b changed.
    expect(blockHunks(["a", "b", "c"], ["a", "B", "c"])).toEqual([
      { from: 1, to: 2, baseFrom: 1, baseTo: 2 },
    ]);
    // x added after a; c removed.
    expect(blockHunks(["a", "b", "c"], ["a", "x", "b"])).toEqual([
      { from: 1, to: 2, baseFrom: 1, baseTo: 1 },
      { from: 3, to: 3, baseFrom: 2, baseTo: 3 },
    ]);
    // A file made from nothing is one place.
    expect(blockHunks([], ["a", "b"])).toEqual([
      { from: 0, to: 2, baseFrom: 0, baseTo: 0 },
    ]);
  });
});

describe("a change to a file not open, as revisions", () => {
  const blocks = ["# One", "Two.", "Three."].map((markdown, i) => ({
    id: `b${i}`,
    markdown,
  }));

  it("replaces, deletes and adds each run that differs, by its blocks", () => {
    expect(revisionProposals(blocks, ["# One", "2.", "Three."])).toEqual([
      { action: "replace", block: "b1", text: "2." },
    ]);
    expect(revisionProposals(blocks, ["# One", "Three."])).toEqual([
      { action: "delete", block: "b1" },
    ]);
    expect(
      revisionProposals(blocks, ["# One", "Two.", "Three.", "Four."]),
    ).toEqual([{ action: "insert_after", block: "b2", text: "Four." }]);
    expect(
      revisionProposals(blocks, ["Zero.", ...blocks.map((b) => b.markdown)]),
    ).toEqual([{ action: "insert_before", block: "b0", text: "Zero." }]);
    expect(revisionProposals([], ["New."])).toEqual([
      { action: "append", text: "New." },
    ]);
  });

  it("counts the places a change makes before its file is read", () => {
    expect(placesChanged("A.\n\nB.\n\nC.", "A.\n\nb.\n\nC.\n\nD.")).toBe(2);
    expect(placesChanged("A.", "A.")).toBe(0);
    // Too long to diff block by block: one place, read at once.
    const many = (tag: string) =>
      Array.from({ length: 600 }, (_, i) => `${i % 2 ? tag : "s"}${i}.`).join(
        "\n\n",
      );
    expect(placesChanged(many("a"), many("b"))).toBe(1);
  });
});

describe("blockHunks on a long document", () => {
  it("diffs a single edit block by block however long the document", () => {
    const base = Array.from({ length: 5000 }, (_, i) => `Block ${i}.`);
    const now = base.map((b, i) => (i === 2500 ? "Changed." : b));
    expect(blockHunks(base, now)).toEqual([
      { from: 2500, to: 2501, baseFrom: 2500, baseTo: 2501 },
    ]);
  });

  it("anchored, finds each of edits far apart, and repeated blocks between", () => {
    const base = Array.from({ length: 5000 }, (_, i) => `Block ${i}.`);
    const now = base.map((b, i) => (i === 10 ? "Changed." : b));
    now.splice(4000, 0, "Added.");
    // Blocks that repeat are no anchors, but the gaps around them diff.
    base[3000] = base[3001] = now[3000] = now[3001] = "---";
    expect(blockHunks(base, now, { anchored: true })).toEqual([
      { from: 10, to: 11, baseFrom: 10, baseTo: 11 },
      { from: 4000, to: 4001, baseFrom: 4000, baseTo: 4000 },
    ]);
  });
});
