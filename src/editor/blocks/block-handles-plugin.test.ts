// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import { EditorState } from "@milkdown/kit/prose/state";
import { EditorView } from "@milkdown/kit/prose/view";
import { blockHandlesPlugin } from "./block-handles-plugin";

afterEach(() => document.body.replaceChildren());

it("under a finger, stands by the caret's block again as the editor takes the focus back", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "paragraph+" },
      paragraph: { content: "text*", toDOM: () => ["p", 0] },
      text: {},
    },
  });
  const root = document.body.appendChild(document.createElement("div"));
  const view = new EditorView(root, {
    state: EditorState.create({
      doc: schema.node("doc", null, [
        schema.node("paragraph", null, [schema.text("First")]),
      ]),
      plugins: [blockHandlesPlugin(true)],
    }),
  });
  const handle = root.querySelector<HTMLElement>(".block-handle")!;
  // A finger's press, then the focus elsewhere (a menu open).
  const press = new Event("pointerdown", { bubbles: true });
  Object.defineProperty(press, "pointerType", { value: "touch" });
  view.dom.dispatchEvent(press);
  view.dispatch(view.state.tr);
  expect(handle.hidden).toBe(true);
  // The menu closed: the focus back in the editor, no transaction.
  view.dom.focus();
  expect(view.hasFocus()).toBe(true);
  expect(handle.hidden).toBe(false);
  view.destroy();
});
