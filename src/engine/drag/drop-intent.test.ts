import { describe, expect, it } from "vitest";
import { ENTRY_EDGE_DWELL, entryDwell } from "./drop-intent";

describe("an edge the drag came onto the documents by", () => {
  it("is not taken while the pointer passes over it", () => {
    const edge = entryDwell();
    expect(edge.settle("left", 5, 100, 0).taken).toBe(false);
    expect(edge.settle("left", 15, 100, 40).taken).toBe(false);
  });

  it("is taken once the pointer rests on it, a drift of a few px included", () => {
    const edge = entryDwell();
    const first = edge.settle("left", 10, 100, 0);
    expect(first).toEqual({ taken: false, again: ENTRY_EDGE_DWELL });
    expect(edge.settle("left", 13, 103, 200).taken).toBe(false);
    expect(edge.settle("left", 13, 103, ENTRY_EDGE_DWELL).taken).toBe(true);
  });

  it("starts again when the pointer moves on, or comes to another edge", () => {
    const edge = entryDwell();
    edge.settle("left", 10, 100, 0);
    expect(edge.settle("left", 10, 160, 200)).toEqual({
      taken: false,
      again: ENTRY_EDGE_DWELL,
    });
    expect(edge.settle("top", 10, 160, 400).taken).toBe(false);
    expect(edge.settle("top", 10, 160, 400 + ENTRY_EDGE_DWELL).taken).toBe(
      true,
    );
  });

  it("left and come back to, it waits its dwell again", () => {
    const edge = entryDwell();
    edge.settle("left", 10, 100, 0);
    expect(edge.settle("left", 10, 100, ENTRY_EDGE_DWELL).taken).toBe(true);
    edge.reset();
    expect(edge.settle("left", 10, 100, 1000).taken).toBe(false);
  });
});
