// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import type { Editor } from "@milkdown/kit/core";
import { editorViewCtx } from "@milkdown/kit/core";
import { createTestEditor } from "./editor-test-kit";
import { countScripts, NO_TEXT, textLang, textLangKey } from "./text-lang";

const langOf = (text: string) => textLang(countScripts(text));

describe("textLang", () => {
  it("names the East Asian script with the most characters", () => {
    expect(langOf("吾輩は猫である。名前はまだ無い。")).toBe("ja");
    expect(langOf("대한민국은 민주공화국이다. 漢字")).toBe("ko");
    expect(langOf("这是我们说的话")).toBe("zh-Hans");
    expect(langOf("這是我們說的話")).toBe("zh-Hant");
    expect(langOf("直角")).toBe("zh-Hans");
  });

  it("leaves text mostly in Latin letters to the interface's language", () => {
    expect(langOf("An English note with one word 中文.")).toBeNull();
    expect(langOf("")).toBeNull();
    expect(textLang(NO_TEXT)).toBeNull();
  });
});

const editors: Editor[] = [];
afterEach(async () => {
  await Promise.all(editors.splice(0).map((e) => e.destroy()));
});

describe("textLangPlugin", () => {
  it("puts the text's lang on the editor, and keeps its counts by what each edit changed", async () => {
    const editor = await createTestEditor("English words\n\n中文");
    editors.push(editor);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    expect(view.dom.hasAttribute("lang")).toBe(false);
    const end = view.state.doc.content.size - 1;
    view.dispatch(
      view.state.tr.insertText("吾輩は猫である。名前はまだ無い。", end),
    );
    expect(view.dom.getAttribute("lang")).toBe("ja");
    view.dispatch(view.state.tr.delete(1, 8));
    const { doc } = view.state;
    const whole = countScripts(doc.textBetween(0, doc.content.size, "\n", " "));
    expect(textLangKey.getState(view.state)).toEqual(whole);
    view.dispatch(view.state.tr.delete(0, view.state.doc.content.size));
    expect(view.dom.hasAttribute("lang")).toBe(false);
  });
});
