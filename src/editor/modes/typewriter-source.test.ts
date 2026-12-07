import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { typewriterSource } from "./mode-caret";

describe("Typewriter Mode in the source", () => {
  it("centres the caret in the same update as the edit or move, never a frame later", () => {
    let on = true;
    const state = EditorState.create({
      doc: "one\ntwo\nthree",
      extensions: typewriterSource(() => on),
    });
    expect(state.update({ selection: { anchor: 5 } }).effects).toHaveLength(1);
    expect(
      state.update({ changes: { from: 0, insert: "x" } }).effects,
    ).toHaveLength(1);
    expect(state.update({}).effects).toHaveLength(0);
    on = false;
    expect(state.update({ selection: { anchor: 5 } }).effects).toHaveLength(0);
  });
});
