// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { Editor } from "@milkdown/kit/core";
import { editorViewCtx } from "@milkdown/kit/core";
import type { EditorView } from "@milkdown/kit/prose/view";
import { createTestEditor } from "./editor-test-kit";
import { CJK_MARK_CLASS } from "./cjk-marks-plugin";

const editors: Editor[] = [];
afterEach(async () => {
  await Promise.all(editors.splice(0).map((e) => e.destroy()));
});

async function viewOf(markdown: string): Promise<EditorView> {
  const editor = await createTestEditor(markdown);
  editors.push(editor);
  return editor.action((ctx) => ctx.get(editorViewCtx));
}

const marked = (view: EditorView) =>
  [...view.dom.querySelectorAll(`.${CJK_MARK_CLASS}`)].map(
    (el) => el.textContent,
  );

/** Where `text` starts in the document. */
function find(view: EditorView, text: string): number {
  let at = -1;
  view.state.doc.descendants((node, pos) => {
    const i = node.isText ? node.text!.indexOf(text) : -1;
    if (at < 0 && i >= 0) at = pos + i;
  });
  return at;
}

describe("cjkMarksPlugin", () => {
  it("marks a CJK run's quotes, not a Latin sentence's, in one document", async () => {
    const view = await viewOf(
      "他说：“我们走吧……”\n\nThen he said “let’s go” — in English.\n\nEnglish “中文” **“粗体”** `“code”`",
    );
    expect(marked(view)).toEqual(["“", "……”", "“", "”", "“", "”"]);
  });

  it("keeps the marks by what each edit changed, as a fresh read would", async () => {
    const view = await viewOf("He said “go” now.\n\n他说“走”。");
    expect(marked(view)).toEqual(["“", "”"]);
    // Chinese typed into the English quotation makes its quotes Chinese.
    const go = find(view, "go");
    view.dispatch(view.state.tr.insertText("走吧", go, go + 2));
    expect(marked(view)).toEqual(["“", "”", "“", "”"]);
    // And back.
    const zou = find(view, "走吧");
    view.dispatch(view.state.tr.insertText("go", zou, zou + 2));
    expect(marked(view)).toEqual(["“", "”"]);
  });

  it("waits for an input method's commit before redrawing", async () => {
    const view = await viewOf("他说“");
    const end = view.state.doc.content.size - 1;
    // The preedit's Latin letters are not yet the text.
    view.dispatch(
      view.state.tr.insertText("ni", end).setMeta("composition", 1),
    );
    expect(marked(view)).toEqual(["“"]);
    view.dispatch(
      view.state.tr.insertText("你", end, end + 2).setMeta("composition", 1),
    );
    expect(marked(view)).toEqual(["“"]);
    view.dom.dispatchEvent(new CompositionEvent("compositionend"));
    expect(marked(view)).toEqual(["“"]);
  });
});
