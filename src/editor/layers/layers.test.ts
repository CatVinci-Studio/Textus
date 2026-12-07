// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { editorViewCtx, type Editor } from "@milkdown/kit/core";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import { registerBlockType } from "../block-types/block-type";
import { createTestEditor } from "../editor-test-kit";
import { drawsLayer, layerNames, Marks, textMark, widgetMark } from "./layers";

let editor: Editor | null = null;
afterEach(async () => {
  await editor?.destroy();
  editor = null;
});

// An owner outside the editor: it keeps where its marks are and says what
// each is; it makes no decoration and no DOM for the text marks.
const key = new PluginKey<Marks>("test-layer");
const owner = $prose(
  () =>
    new Plugin<Marks>({
      key,
      state: {
        init: () => Marks.empty,
        apply: (tr, marks) =>
          (tr.getMeta(key) as Marks | undefined) ??
          marks.map(tr.mapping, tr.doc),
      },
      props: { ...drawsLayer("test notes", (state) => key.getState(state)) },
    }),
);

describe("a layer", () => {
  it("is drawn by the editor from its owner's marks, and follows edits", async () => {
    // Put on the editor the way anything outside it is (block-types/).
    const remove = registerBlockType({
      name: "test notes",
      draws: () => [owner],
    });
    editor = await createTestEditor("one two three\n");
    remove();
    const view = editor.ctx.get(editorViewCtx);
    const at = view.state.doc.textContent.indexOf("two") + 1;
    const badge = document.createElement("b");
    badge.textContent = "1";
    view.dispatch(
      view.state.tr.setMeta(
        key,
        Marks.of(view.state.doc, [
          textMark(at, at + 3, { class: "noted" }, { id: "n1" }),
          widgetMark(at + 3, badge, { side: 1, key: "n1" }),
        ]),
      ),
    );
    expect(view.dom.querySelector(".noted")?.textContent).toBe("two");
    expect(view.dom.querySelector("b")?.textContent).toBe("1");
    expect(layerNames()).toContain("test notes");

    // Text typed before it: the mark is where its words went.
    view.dispatch(view.state.tr.insertText("zero ", 1));
    expect(view.dom.querySelector(".noted")?.textContent).toBe("two");
    const [mark] = key
      .getState(view.state)!
      .find(undefined, undefined, (s) => s.id === "n1");
    expect([mark.from, mark.to]).toEqual([at + 5, at + 8]);

    // Its words deleted: the mark goes with them.
    view.dispatch(view.state.tr.delete(mark.from, mark.to));
    expect(view.dom.querySelector(".noted")).toBeNull();
  });
});
