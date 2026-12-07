// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import { EditorState } from "@milkdown/kit/prose/state";
import { EditorView } from "@milkdown/kit/prose/view";
import { refractor } from "refractor";
import {
  COLOUR_AFTER,
  LONG_BLOCK,
  highlightPlugin,
} from "./syntax-highlight-plugin";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { content: "text*", group: "block", toDOM: () => ["p", 0] },
    code_block: {
      content: "text*",
      group: "block",
      code: true,
      attrs: { language: { default: "javascript" } },
      toDOM: () => ["pre", ["code", 0]],
    },
    text: {},
  },
});

const code = (lines: number) =>
  Array.from({ length: lines }, (_, i) => `const v${i} = f(${i}); // c`).join(
    "\n",
  );

let view: EditorView;
function mount(text: string) {
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text("intro")]),
    schema.node("code_block", null, [schema.text(text)]),
  ]);
  view = new EditorView(document.createElement("div"), {
    state: EditorState.create({ doc, plugins: [highlightPlugin()] }),
  });
}
/** The colours as drawing the whole document now would give them. */
const fresh = () =>
  EditorState.create({ doc: view.state.doc, plugins: [highlightPlugin()] });
const tokens = (state: EditorState) =>
  state.plugins[0]
    .getState(state)
    .set.find()
    .map((d: { from: number; to: number }) => [d.from, d.to]);

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  view.destroy();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("syntax colours", () => {
  it("colours a short block again at once", () => {
    mount(code(20));
    view.dispatch(view.state.tr.insertText("x", 10));
    expect(tokens(view.state)).toEqual(tokens(fresh()));
  });

  it("reads a long block again only after a pause in typing", () => {
    const text = code(1000);
    expect(text.length).toBeGreaterThan(LONG_BLOCK);
    mount(text);
    const read = vi.spyOn(refractor, "highlight");
    const before = tokens(view.state).length;
    for (let i = 0; i < 5; i++) {
      view.dispatch(view.state.tr.insertText("x", 10));
      vi.advanceTimersByTime(COLOUR_AFTER / 2);
    }
    // Each key a few ms apart: the colours only moved with the text.
    expect(read).not.toHaveBeenCalled();
    expect(tokens(view.state)).toHaveLength(before);
    vi.advanceTimersByTime(COLOUR_AFTER);
    expect(read).toHaveBeenCalledTimes(1);
    expect(tokens(view.state)).toEqual(tokens(fresh()));
  });

  it("leaves a block written under a composition as it is until the composition settles", () => {
    mount(code(20));
    const read = vi.spyOn(refractor, "highlight");
    window.dispatchEvent(new CompositionEvent("compositionstart"));
    view.dispatch(
      view.state.tr.insertText("注释", 10).setMeta("composition", 1),
    );
    vi.advanceTimersByTime(COLOUR_AFTER * 2);
    expect(read).not.toHaveBeenCalled();
    window.dispatchEvent(new CompositionEvent("compositionend", { data: "" }));
    view.dom.dispatchEvent(new CompositionEvent("compositionend"));
    return Promise.resolve().then(() => {
      expect(read).toHaveBeenCalledTimes(1);
      expect(tokens(view.state)).toEqual(tokens(fresh()));
    });
  });
});
