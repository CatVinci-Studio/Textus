// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "@milkdown/kit/core";
import type { Node } from "@milkdown/kit/prose/model";
import { editorViewCtx } from "@milkdown/kit/core";
import { createTestEditor } from "./editor-test-kit";
import {
  countScripts,
  nextLang,
  NO_TEXT,
  textLang,
  textLangKey,
  type TextLang,
} from "./text-lang";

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
    expect(textLangKey.getState(view.state)?.counts).toEqual(whole);
    view.dispatch(view.state.tr.delete(0, view.state.doc.content.size));
    expect(view.dom.hasAttribute("lang")).toBe(false);
  });
});

describe("nextLang", () => {
  it("keeps the lang until another script leads by a quarter", () => {
    const balanced = countScripts("中文中文中文中文 abcdefgh");
    expect(nextLang(balanced, "zh-Hans")).toBe("zh-Hans");
    expect(
      nextLang(countScripts("中文中文中文中文 abcdefghi"), "zh-Hans"),
    ).toBe("zh-Hans");
    expect(
      nextLang(countScripts("中文中文 abcdefghijk"), "zh-Hans"),
    ).toBeNull();
    expect(nextLang(countScripts("中文中文中 abcd"), null)).toBeNull();
    expect(nextLang(countScripts("中文中文中文 abcd"), null)).toBe("zh-Hans");
    // Pasted into an empty document: nothing held the old lang back.
    const pasted = countScripts(
      "吾輩は猫である。名前はまだ無い。彼はどこで生れたかと聞いた He asked where were you born",
    );
    expect(nextLang(pasted, null)).toBeNull();
    expect(nextLang(pasted, null, countScripts(""))).toBe("ja");
  });
});

describe("textLangPlugin under a composition", () => {
  it("holds the lang while a preedit's letters are in, and counts no code", async () => {
    const editor = await createTestEditor(
      "中文的笔记\n\n```js\nconst a = b;\n```",
    );
    editors.push(editor);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    expect(view.dom.getAttribute("lang")).toBe("zh-Hans");
    const end = view.state.doc.child(0).nodeSize - 1;
    view.dispatch(
      view.state.tr.insertText("zhongwenbiji", end).setMeta("composition", 1),
    );
    expect(view.dom.getAttribute("lang")).toBe("zh-Hans");
    view.dispatch(
      view.state.tr
        .insertText("中文笔记", end, end + "zhongwenbiji".length)
        .setMeta("composition", 1),
    );
    view.dispatch(view.state.tr.insertText("。"));
    expect(view.dom.getAttribute("lang")).toBe("zh-Hans");
    expect(textLangKey.getState(view.state)?.counts.latin).toBe(0);
  });

  it("decides once the composition is over", async () => {
    const editor = await createTestEditor("中文");
    editors.push(editor);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    view.dispatch(
      view.state.tr
        .insertText(" an English sentence", 3)
        .setMeta("composition", 1),
    );
    expect(view.dom.getAttribute("lang")).toBe("zh-Hans");
    view.dispatch(view.state.tr.setMeta("settle", true));
    expect(view.dom.hasAttribute("lang")).toBe(false);
  });
});

describe("textLangPlugin's counts", () => {
  it("stay those of the prose through splits, joins, wraps and code", async () => {
    const editor = await createTestEditor("中文 one\n\n- 這是 two\n\nthree 三");
    editors.push(editor);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    const prose = () => {
      const into = { ...NO_TEXT };
      view.state.doc.descendants((node) => {
        if (!node.isTextblock) return true;
        if (!node.type.spec.code) countScripts(node.textContent, 1, into);
        return false;
      });
      return into;
    };
    const { schema } = view.state;
    const edits = [
      () => view.state.tr.split(3),
      () => view.state.tr.join(view.state.doc.child(0).nodeSize),
      () => view.state.tr.setBlockType(1, 1, schema.nodes.code_block),
      () => view.state.tr.setBlockType(1, 1, schema.nodes.paragraph),
      () => view.state.tr.delete(2, view.state.doc.content.size - 3),
      () => view.state.tr.insertText("漢字 and more", 1),
      () => view.state.tr.insertText("们𠀀x", 3),
      // Half of a pair replaced: 𠀀 to 𠀁.
      () => view.state.tr.insertText("\udc01", 5, 6),
      () => view.state.tr.delete(2, 4),
      () => view.state.tr.insertText("two ", 2).insertText("三", 4).split(5),
    ];
    for (const edit of edits) {
      view.dispatch(edit());
      expect(textLangKey.getState(view.state)?.counts).toEqual(prose());
    }
  });

  it("read only what is typed, not the paragraph it is typed in", async () => {
    const editor = await createTestEditor("中文 words ".repeat(5000));
    editors.push(editor);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    const block = view.state.doc.child(0);
    let read = 0;
    const between = vi.spyOn(
      Object.getPrototypeOf(block) as Node,
      "textBetween",
    );
    const text = vi.spyOn(
      Object.getPrototypeOf(block) as Node,
      "textContent",
      "get",
    );
    const { counts } = textLangKey.getState(view.state)!;
    const tr = view.state.tr.insertText("字", 20);
    between.mockClear();
    text.mockClear();
    const next = textLangKey
      .get(view.state)!
      .spec.state!.apply.call(
        textLangKey.get(view.state)!,
        tr,
        { counts, lang: "zh-Hans" },
        view.state,
        view.state,
      ) as TextLang;
    for (const r of [...between.mock.results, ...text.mock.results])
      read += String(r.value).length;
    vi.restoreAllMocks();
    expect(next.counts.han).toBe(counts.han + 1);
    expect(read).toBeLessThan(10);
  });
});
