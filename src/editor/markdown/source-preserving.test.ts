// @vitest-environment jsdom
import { mathValue } from "../math/math-source";
import { afterEach, describe, expect, it } from "vitest";
import type { Editor } from "@milkdown/kit/core";
import {
  editorViewCtx,
  parserCtx,
  remarkCtx,
  serializerCtx,
} from "@milkdown/kit/core";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { createTestEditor } from "../editor-test-kit";
import {
  detectFormat,
  toEditorText,
  toFileText,
} from "../document/file-format";
import { readSourceBlocks, writePreservingSource } from "./source-preserving";

const editors: Editor[] = [];
afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
});

/** Where top-level block `index` starts. */
function blockStart(doc: ProseNode, index: number): number {
  let pos = 0;
  for (let j = 0; j < index; j++) pos += doc.child(j).nodeSize;
  return pos;
}

/** Where the text of top-level block `index` (its first textblock) ends. */
function endOfBlock(doc: ProseNode, index: number): number {
  const pos = blockStart(doc, index);
  const block = doc.child(index);
  if (block.isTextblock) return pos + block.nodeSize - 1;
  let end = -1;
  block.descendants((node, offset) => {
    if (end < 0 && node.isTextblock) end = pos + 1 + offset + node.nodeSize - 1;
    return end < 0;
  });
  return end;
}

/** Types `text` at the end of top-level block `index`. */
const typeInto =
  (index: number, text = " edited") =>
  (view: EditorView) =>
    view.dispatch(
      view.state.tr.insertText(text, endOfBlock(view.state.doc, index)),
    );

/** Deletes top-level block `index`. */
const deleteBlock = (index: number) => (view: EditorView) => {
  const { doc } = view.state;
  const from = blockStart(doc, index);
  view.dispatch(view.state.tr.delete(from, from + doc.child(index).nodeSize));
};

/** Opens `markdown`, makes `edit`, and returns what a save writes. */
async function saveAfter(
  markdown: string,
  edit: (view: EditorView) => void,
): Promise<string> {
  const editor = await createTestEditor(markdown);
  editors.push(editor);
  return editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const source = readSourceBlocks(ctx, markdown, view.state.doc);
    expect(source).not.toBeNull();
    edit(view);
    return writePreservingSource(ctx, source!, view.state.doc);
  });
}

/** What the editor reads `markdown` as, for comparing two files' meaning. */
async function readAs(markdown: string): Promise<ProseNode> {
  const editor = await createTestEditor("");
  editors.push(editor);
  return editor.action((ctx) => ctx.get(parserCtx)(markdown));
}

describe("saving after an edit elsewhere keeps as written", () => {
  it.each([
    ["underscore emphasis", "Some _em_ and __strong__ text"],
    ["a strikethrough", "Some ~~struck~~ text"],
    ["a setext heading", "Title\n====="],
    ["a setext subheading", "Subtitle\n--------"],
    ["an unpadded table", "| a | b |\n|---|:-:|\n| 1 | 22 |"],
    ["snake_case", "a snake_case name"],
    ["a [1] citation", "As shown [1], and [2, 3]."],
    ["an &nbsp;", "a&nbsp;b &amp; c"],
    ["a 1. 1. 1. list", "1. one\n1. two\n1. three"],
    ["a wide list indent", "-   wide\n-   indent\n\n    more"],
    ["a two-space hard break", "line one  \nline two"],
    ["a wikilink", "See [[Page]], [[Page|shown]] and [[Note#Heading]]."],
    ["a #tag", "#tag at the start of a line"],
    ["a star rule", "* * *"],
    ["an indented code block", "    code"],
    ["an autolink in angle brackets", "<https://x.org>"],
    ["an HTML comment", "<!-- note -->"],
  ])("%s", async (_name, block) => {
    const markdown = `Edit me\n\n${block}\n\nAnd me\n`;
    expect(await saveAfter(markdown, typeInto(0))).toBe(
      `Edit me edited\n\n${block}\n\nAnd me\n`,
    );
    expect(await saveAfter(markdown, typeInto(2))).toBe(
      `Edit me\n\n${block}\n\nAnd me edited\n`,
    );
  });

  it("writes an untouched document back byte for byte", async () => {
    const markdown =
      "Title\n=====\n\n\n_em_ and __strong__\n\n* a\n* b\n\n[r]: https://x.org\n";
    expect(await saveAfter(markdown, () => {})).toBe(markdown);
  });

  it("writes an edit that was undone back byte for byte", async () => {
    const markdown = "Title\n=====\n\n_em_ text\n";
    const editor = await createTestEditor(markdown);
    editors.push(editor);
    const out = editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const before = view.state.doc;
      const source = readSourceBlocks(ctx, markdown, before)!;
      typeInto(1)(view);
      // As undo leaves it: the block's old node back in place.
      const { doc } = view.state;
      view.dispatch(
        view.state.tr.replaceWith(
          blockStart(doc, 1),
          blockStart(doc, 1) + doc.child(1).nodeSize,
          before.child(1),
        ),
      );
      return writePreservingSource(ctx, source, view.state.doc);
    });
    expect(out).toBe(markdown);
  });

  it("keeps a reference link's definitions", async () => {
    const markdown =
      'A [link][r], a [collapsed][] one and a [shortcut].\n\nEdit me\n\n[r]: https://x.org\n[collapsed]: https://y.org "Why"\n[shortcut]: <https://z.org>\n';
    expect(await saveAfter(markdown, typeInto(1))).toBe(
      markdown.replace("Edit me", "Edit me edited"),
    );
  });

  it("writes a reference link in an edited block as a reference", async () => {
    const markdown =
      "A [link][r], a [collapsed][] one and a [shortcut].\n\n[r]: https://x.org\n\n[collapsed]: https://y.org\n\n[shortcut]: https://z.org\n";
    expect(await saveAfter(markdown, typeInto(0, " More"))).toBe(
      markdown.replace("[shortcut].", "[shortcut]. More"),
    );
  });

  it("writes a reference image in an edited block as a reference", async () => {
    const markdown = "An ![image][pic] here\n\n[pic]: a.png\n";
    expect(await saveAfter(markdown, typeInto(0))).toBe(
      "An ![image][pic] here edited\n\n[pic]: a.png\n",
    );
  });

  it("writes wikilinks and a #tag in an edited block as written", async () => {
    const markdown = "#idea [[Page]] and [[a_b|the *b*]] _x_\n";
    expect(await saveAfter(markdown, typeInto(0))).toBe(
      "#idea [[Page]] and [[a_b|the *b*]] _x_ edited\n",
    );
  });

  it.each([
    [
      "an Obsidian task state, with the rest of its list",
      "- [/] half\n- [-] dropped\n- [ ] open\n",
      "- [/] half edited\n- [-] dropped\n- [ ] open\n",
    ],
    ["an inline footnote", "a^[note] b\n", "a^[note] b edited\n"],
    [
      "an escaped # that isn't a tag",
      "a \\#notatag and \\#2\n",
      "a \\#notatag and \\#2 edited\n",
    ],
    ["an entity", "a&nbsp;b &amp; c\n", "a&nbsp;b &amp; c edited\n"],
    [
      "escaped brackets",
      "see \\[1\\] and [b]\n",
      "see \\[1\\] and [b] edited\n",
    ],
  ])("keeps %s in an edited block as written", async (_, markdown, saved) => {
    expect(await saveAfter(markdown, typeInto(0))).toBe(saved);
  });

  it("still escapes what the user typed that would read as syntax, and nothing else", async () => {
    // The stars would be an emphasis; the bracket and parenthesis open
    // nothing. The file's own escape stays as it wrote it.
    const out = await saveAfter("a \\[b\n", typeInto(0, " *c* [d](e"));
    expect(out).toBe("a \\[b \\*c\\* [d](e\n");
    expect(await saveAfter("a\n", typeInto(0, " my_file_name 2 * 3"))).toBe(
      "a my_file_name 2 * 3\n",
    );
  });

  it("reads a table formula's \\| as one bar and writes a typed | as \\|", async () => {
    const markdown = "| a | b |\n| - | - |\n| x | $a \\| b$ |\n";
    let formula = "";
    const out = await saveAfter(markdown, (view) => {
      view.state.doc.descendants((node, pos) => {
        if (node.type.name !== "math_inline") return;
        formula = mathValue(node);
        view.dispatch(view.state.tr.insertText("|c", pos + node.nodeSize - 2));
      });
    });
    expect(formula).toBe("a | b");
    expect(out).toContain("| x | $a \\| b\\|c$ |\n");
    expect(out.split("\n")[0]).toBe("| a | b |");
  });

  it("escapes a bar typed after a formula's \\\\ so the cell holds", async () => {
    const markdown = "| a | b |\n| - | - |\n| x | $a$ |\n";
    const out = await saveAfter(markdown, (view) => {
      view.state.doc.descendants((node, pos) => {
        if (node.type.name !== "math_inline") return;
        view.dispatch(
          view.state.tr.insertText("\\\\|c", pos + node.nodeSize - 2),
        );
      });
    });
    expect(out).toContain("| x | $a\\\\\\|c$ |\n");
  });

  it("still escapes a # that would open a heading", async () => {
    const out = await saveAfter("Edit me\n", (view) => {
      const end = endOfBlock(view.state.doc, 0);
      view.dispatch(view.state.tr.insertText("# not a heading", 1, end));
    });
    expect(out).toBe("\\# not a heading\n");
  });

  it("writes the changed block in the file's own hand", async () => {
    const markdown = "__em__ here\n\nTitle\n=====\n";
    expect(await saveAfter(markdown, typeInto(0))).toBe(
      "__em__ here edited\n\nTitle\n=====\n",
    );
    // An underlined heading and a starred list, edited, stay as they were.
    expect(await saveAfter("Title\n=====\n\nText\n", typeInto(0))).toBe(
      "Title edited\n=====\n\nText\n",
    );
    expect(await saveAfter("* one\n* two\n", typeInto(0))).toBe(
      "* one edited\n* two\n",
    );
  });

  it("keeps front matter exactly", async () => {
    const markdown = "---\ntitle:  x\n---\n\nEdit me\n";
    expect(await saveAfter(markdown, typeInto(1))).toBe(
      "---\ntitle:  x\n---\n\nEdit me edited\n",
    );
  });

  it("keeps the blank lines around an edited block", async () => {
    const markdown = "a\n\n\n\nb\n\n\nc\n\nd\n";
    expect(await saveAfter(markdown, typeInto(1))).toBe(
      "a\n\n\n\nb edited\n\n\nc\n\nd\n",
    );
  });

  it("keeps an unaligned table's other rows as written, a lined-up one lined up", async () => {
    const loose = "|a|b|\n|-|:-|\n|1|2|\n|33|4|\n";
    expect(await saveAfter(loose, typeInto(0, "x"))).toBe(
      "|ax|b|\n|-|:-|\n|1|2|\n|33|4|\n",
    );
    const compact = "|a|b|\n|-|-|\n|1|2|\n";
    expect(await saveAfter(compact, typeInto(0, "x"))).toBe(
      "|ax|b|\n|-|-|\n|1|2|\n",
    );
    const lined = "| a | b |\n| - | - |\n| 1 | 2 |\n";
    expect(await saveAfter(lined, typeInto(0, "xx"))).toBe(
      "| axx | b |\n| --- | - |\n| 1   | 2 |\n",
    );
  });

  it.each([
    ["1) one\n2) two\n", "1) one edited\n2) two\n"],
    ["1. one\n1. two\n", "1. one edited\n1. two\n"],
    ["- one\n    - two\n", "- one edited\n    - two\n"],
    ["# Title #\n", "# Title edited #\n"],
    ["~~~\ncode\n~~~\n", "~~~\ncode edited\n~~~\n"],
    ["one  \ntwo\n", "one  \ntwo edited\n"],
  ])("writes %j edited in its own hand", async (markdown, saved) => {
    expect(await saveAfter(markdown, typeInto(0))).toBe(saved);
  });

  it("keeps the escape on a typed [ref] the file defines elsewhere", async () => {
    const link = "first para\n\n[ref]: https://x.test\n";
    expect(await saveAfter(link, typeInto(0, " see [ref] here"))).toBe(
      "first para see \\[ref] here\n\n[ref]: https://x.test\n",
    );
    const note = "a\n\n[^1]: note\n";
    const out = await saveAfter(note, typeInto(0, " see [^1]"));
    expect((await readAs(out)).child(0).textContent).toBe("a see [^1]");
  });

  it("keeps each edited paragraph's own emphasis", async () => {
    const markdown = "__a__ and **b**\n\n_c_ here\n";
    const out = await saveAfter(markdown, (view) => {
      typeInto(1)(view);
      typeInto(0)(view);
    });
    expect(out).toBe("__a__ and **b** edited\n\n_c_ here edited\n");
  });

  it("writes nothing for an empty paragraph added at the end", async () => {
    const markdown = "_a_\n\n```\ncode\n```\n";
    const out = await saveAfter(markdown, (view) => {
      const { doc, schema } = view.state;
      view.dispatch(
        view.state.tr.insert(doc.content.size, schema.nodes.paragraph.create()),
      );
    });
    expect(out).toBe(markdown);
  });

  it("leaves an empty file empty when what was typed is taken out again", async () => {
    const out = await saveAfter("", (view) => {
      view.dispatch(view.state.tr.insertText("word", 1));
      view.dispatch(view.state.tr.delete(1, 5));
    });
    expect(out).toBe("");
  });

  it("keeps a missing final newline", async () => {
    expect(await saveAfter("_a_\n\nb", typeInto(0))).toBe("_a_ edited\n\nb");
    expect(await saveAfter("_a_\n\nb", typeInto(1))).toBe("_a_\n\nb edited");
  });

  it("serializes a list an item of which changed", async () => {
    // A list is one block: an edit in it serializes the whole list.
    const markdown = "Para _x_\n\n* a\n* b\n";
    expect(await saveAfter(markdown, typeInto(1))).toBe(
      "Para _x_\n\n* a edited\n* b\n",
    );
  });

  it("keeps blocks that were moved", async () => {
    const markdown = "_one_\n\n_two_\n\n_three_\n";
    const out = await saveAfter(markdown, (view) => {
      const first = view.state.doc.child(0);
      const tr = view.state.tr.delete(0, first.nodeSize);
      view.dispatch(tr.insert(tr.doc.content.size, first));
    });
    expect(out).toBe("_two_\n\n_three_\n\n_one_\n");
  });

  it("makes two lists one once what stood between them is deleted", async () => {
    const out = await saveAfter("- a\n\nbetween\n\n- b\n", deleteBlock(1));
    const doc = await readAs(out);
    expect(doc.childCount).toBe(1);
    expect(doc.child(0).childCount).toBe(2);
  });

  it("keeps two lists the file has apart through an edit elsewhere", async () => {
    const out = await saveAfter("- a\n\n* b\n\nlast\n", deleteBlock(2));
    const doc = await readAs(out);
    expect(doc.childCount).toBe(2);
    expect(doc.child(0).type.name).toBe("bullet_list");
    expect(doc.child(1).type.name).toBe("bullet_list");
  });

  it("doesn't open front matter with a rule that becomes the first block", async () => {
    const out = await saveAfter(
      "Lead\n\n---\n\ntitle: x\n\n---\n",
      deleteBlock(0),
    );
    expect(out.startsWith("---")).toBe(false);
    expect((await readAs(out)).child(0).type.name).toBe("hr");
  });

  it("keeps an indented code block from joining a list before it", async () => {
    const out = await saveAfter("- item\n\npara\n\n    code\n", deleteBlock(1));
    const doc = await readAs(out);
    expect(doc.childCount).toBe(2);
    expect(doc.child(1).type.name).toBe("code_block");
  });

  it("keeps a file's own <br> through an edit elsewhere", async () => {
    // A heading's id is set by a transaction on opening, which must not turn
    // the file's <br>s into breaks.
    const markdown =
      "# Title\n\n- one<br>\n  two\n- **bold**<br>more\n\nEdit me\n";
    expect(await saveAfter(markdown, typeInto(2))).toBe(
      markdown.replace("Edit me", "Edit me edited"),
    );
  });

  it("keeps two code blocks apart when the paragraph between them is emptied", async () => {
    // An empty paragraph writes nothing, so the blocks on either side of
    // it meet: indented code merges, as two lists would.
    const out = await saveAfter("    one\n\npara\n\n    two\n", (view) => {
      const from = blockStart(view.state.doc, 1) + 1;
      view.dispatch(view.state.tr.delete(from, from + "para".length));
    });
    const doc = await readAs(out);
    expect(doc.childCount).toBe(2);
    expect(doc.child(1).textContent).toBe("two");
  });

  it("keeps a block's first-line indent when a block goes in before it", async () => {
    // The space before the marker puts "two" outside the item, as code.
    const markdown = " -    one\n\n     two\n";
    const out = await saveAfter(markdown, (view) => {
      const { schema } = view.state;
      view.dispatch(
        view.state.tr.insert(
          0,
          schema.nodes.heading.create({ level: 2 }, schema.text("New")),
        ),
      );
    });
    expect(out).toBe(`## New\n\n${markdown}`);
  });

  it("keeps a block redrawn as it was beside a block added after it", async () => {
    // A table's Enter on its last row adds one, a second Enter takes it out
    // and leaves the table: the same table, a new node, a paragraph after.
    const markdown = "intro\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n";
    const out = await saveAfter(markdown, (view) => {
      const { doc, schema } = view.state;
      const at = doc.child(0).nodeSize;
      const table = doc.child(1);
      const tr = view.state.tr.delete(at, at + table.nodeSize);
      tr.insert(at, schema.nodeFromJSON(table.toJSON()));
      tr.insert(tr.doc.content.size, schema.nodes.paragraph.create());
      view.dispatch(tr);
    });
    expect(out).toBe(markdown);
  });

  it("checks a list's join with an indented definition elsewhere", async () => {
    // The definitions are read after each join; indented, they joined a list,
    // so blocks around it would serialize too.
    const markdown =
      "Intro _x_\n\n  [r]: https://x.org\n  [s]: https://y.org\n\nPara _y_\n";
    const out = await saveAfter(markdown, (view) => {
      const { schema, doc } = view.state;
      const item = schema.nodes.list_item.create(
        null,
        schema.nodes.paragraph.create(null, schema.text("a")),
      );
      const list = schema.nodes.bullet_list.create(null, item);
      view.dispatch(view.state.tr.insert(doc.content.size, list));
    });
    expect(out).toBe(`${markdown}\n- a\n`);
  });

  it("doesn't bring back a deleted definition a setext heading was read with", async () => {
    // The heading's position starts at the definition's line.
    const markdown = "[foo]: /url\nbar\n===\n\n[foo]\n";
    const out = await saveAfter(markdown, deleteBlock(0));
    expect(out).toBe("bar\n===\n\n[foo]\n");
  });

  it("keeps a Windows file's line endings and BOM through an edit", async () => {
    const raw = "﻿Title\r\n=====\r\n\r\n_em_ text\r\n";
    const out = await saveAfter(toEditorText(raw), typeInto(1));
    expect(toFileText(out, detectFormat(raw))).toBe(
      "﻿Title\r\n=====\r\n\r\n_em_ text edited\r\n",
    );
  });
});

describe("saving a long document", () => {
  it("writes only the changed block", async () => {
    const kinds = [
      (i: number) => `Section ${i}\n----------`,
      (i: number) => `Paragraph ${i} with _em_ and snake_case words.`,
      (i: number) => `- item ${i}\n- item ${i + 1}\n    - nested`,
      (i: number) => "```js\nconst x = " + i + ";\n```",
      (i: number) => `| a | b |\n|---|---|\n| ${i} | y |`,
    ];
    const markdown =
      Array.from({ length: 1000 }, (_, i) => kinds[i % kinds.length](i)).join(
        "\n\n",
      ) + "\n";
    const editor = await createTestEditor(markdown);
    editors.push(editor);
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      expect(view.state.doc.childCount).toBe(1000);
      const source = readSourceBlocks(ctx, markdown, view.state.doc)!;
      typeInto(501, "!")(view);
      const { doc } = view.state;
      const started = performance.now();
      const out = writePreservingSource(ctx, source, doc);
      const preserving = performance.now() - started;
      const before = performance.now();
      ctx.get(serializerCtx)(doc);
      const whole = performance.now() - before;
      expect(out).toBe(
        markdown.replace(
          "Paragraph 501 with _em_ and snake_case words.",
          "Paragraph 501 with _em_ and snake_case words.!",
        ),
      );
      // The whole document is the cost without preservation; logged only.
      console.info(
        `1000 blocks: kept ${preserving.toFixed(1)} ms, whole ${whole.toFixed(1)} ms`,
      );
    });
  }, 60_000);

  it("reads a typed-in paragraph back with only the footnotes it names", async () => {
    const notes = Array.from(
      { length: 300 },
      (_, i) =>
        `[^n${i}]: Note ${i} with _em_ and a [link](https://x.org/${i}).`,
    );
    const markdown = `Intro\n\nSee [^n250] and [^N7], *here*\n\nOutro\n\n${notes.join("\n\n")}\n`;
    const editor = await createTestEditor(markdown);
    editors.push(editor);
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const source = readSourceBlocks(ctx, markdown, view.state.doc)!;
      const remark = ctx.get(remarkCtx);
      const parse = remark.parse.bind(remark);
      let parsed = 0;
      remark.parse = ((text: string) => {
        parsed += String(text).length;
        return parse(text);
      }) as typeof remark.parse;
      const saves: string[] = [];
      try {
        for (const ch of "abc") {
          typeInto(1, ch)(view);
          saves.push(writePreservingSource(ctx, source, view.state.doc));
        }
      } finally {
        remark.parse = parse;
      }
      expect(saves.at(-1)).toBe(markdown.replace("*here*", "*here*abc"));
      // The 300 footnotes run to about 18,000 characters: read with each of
      // the three saves, they would be parsed several times over.
      expect(parsed).toBeLessThan(6000);
    });
  }, 60_000);
});
