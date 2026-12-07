import { describe, expect, it } from "vitest";
import type { DocTab } from "./doc-tabs";
import { pane, panesOf, type LayoutNode } from "../../ui/layout/tree";
import { withDraftInFront, withTabInFront } from "./window-restore";
import { standIn } from "../../platform/utils/stand-in";

const tabs = [
  { id: "a", path: "/n/Ideas.md" },
  { id: "d", path: null },
] as DocTab[];
const saved: LayoutNode = standIn<LayoutNode>({
  kind: "split",
  direction: "row",
  children: [pane(["a"]), pane(["ai"])],
});

describe("a split brought back at launch", () => {
  it("keeps the draft that was in front in front of its first island", () => {
    const [first] = panesOf(withDraftInFront(saved, tabs, "d"));
    expect(first).toMatchObject({ tabs: ["a", "d"], front: "d" });
  });

  it("is left as saved when a file was in front", () => {
    expect(withDraftInFront(saved, tabs, "a")).toBe(saved);
  });

  it("puts a document opened from outside in front, in its island or the first", () => {
    const two = standIn<LayoutNode>({
      ...saved,
      children: [pane(["a"]), pane(["b", "c"])],
    });
    const held = withTabInFront(two, "b");
    const [, second] = panesOf(held.root);
    expect(second).toMatchObject({ tabs: ["b", "c"], front: "b" });
    expect(held.island).toBe(second.id);
    const fresh = withTabInFront(two, "e");
    expect(panesOf(fresh.root)[0]).toMatchObject({
      tabs: ["a", "e"],
      front: "e",
    });
  });
});
