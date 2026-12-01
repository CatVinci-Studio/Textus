// @vitest-environment jsdom
import { expect, it } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import { EditorState } from "@milkdown/kit/prose/state";
import { EditorView } from "@milkdown/kit/prose/view";
import { streamFollow } from "./stream-follow-plugin";

it("doesn't look through the page for writing while nothing is proposed", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "paragraph+" },
      paragraph: { content: "text*", toDOM: () => ["p", 0] },
      text: {},
    },
  });
  const view = new EditorView(document.createElement("div"), {
    state: EditorState.create({ schema, plugins: [streamFollow()] }),
  });
  let looked = 0;
  const query = view.dom.querySelector.bind(view.dom);
  view.dom.querySelector = ((selector: string) => {
    looked++;
    return query(selector);
  }) as typeof view.dom.querySelector;
  for (let i = 0; i < 10; i++) view.dispatch(view.state.tr.insertText("x"));
  expect(view.state.doc.textContent).toBe("xxxxxxxxxx");
  expect(looked).toBe(0);
  view.destroy();
});
