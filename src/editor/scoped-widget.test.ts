// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { Scope } from "../utils/scope";
import { scopedWidget } from "./scoped-view";

it("takes a widget's scope down as ProseMirror destroys the widget", () => {
  let made: Scope | null = null;
  const destroy = vi.fn();
  const deco = scopedWidget(
    1,
    (_view, _getPos, scope) => {
      made = scope;
      return document.createElement("span");
    },
    { destroy },
  );
  // What ProseMirror calls: the widget's toDOM, later its spec's destroy.
  const type = (
    deco as unknown as {
      type: {
        toDOM: (view: EditorView, getPos: () => number) => Node;
        spec: { destroy: (node: Node) => void };
      };
    }
  ).type;
  const dom = type.toDOM({} as EditorView, () => 1);
  const undone = vi.fn();
  made!.add(undone);
  type.spec.destroy(dom);
  expect(undone).toHaveBeenCalledOnce();
  expect(made!.disposed).toBe(true);
  expect(destroy).toHaveBeenCalledWith(dom);
});
