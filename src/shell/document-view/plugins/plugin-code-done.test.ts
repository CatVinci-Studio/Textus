// @vitest-environment jsdom
import { expect, it } from "vitest";
import type { EditorView } from "@milkdown/kit/prose/view";
import { placeDone } from "./plugin-code-blocks";
import { standIn } from "../../../platform/utils/stand-in";

/** Two code blocks' tools, the second's source open (at 10). */
function page() {
  const dom = document.createElement("div");
  const blocks = [0, 10].map((pos) => {
    const block = document.createElement("div");
    if (pos === 10) block.className = "plugin-code-source-open";
    const actions = document.createElement("div");
    actions.className = "code-block-actions";
    block.append(actions);
    dom.append(block);
    return [pos, block] as const;
  });
  const byPos = new Map(blocks);
  // Looked up by place: never a search of the whole page.
  dom.querySelectorAll = () => {
    throw new Error("searched the whole page");
  };
  const view = { dom, nodeDOM: (pos: number) => byPos.get(pos) ?? null };
  return { view: standIn<EditorView>(view), byPos };
}

it("puts Done in the open block's tools, keeps it there, and takes it away", () => {
  const { view, byPos } = page();
  const done = placeDone(view, 10, null);
  expect(done?.parentElement?.parentElement).toBe(byPos.get(10));
  expect(placeDone(view, 10, done)).toBe(done);
  // A block at 0 whose source isn't open gets none.
  expect(placeDone(view, 0, done)).toBeNull();
  expect(done?.parentElement).toBeNull();
  expect(byPos.get(0)!.querySelector(".plugin-code-done")).toBeNull();
});
