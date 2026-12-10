// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { Plugin } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { RemarkPluginRaw } from "@milkdown/kit/transformer";
import { $nodeSchema, $prose, $remark } from "@milkdown/kit/utils";
import { closeViews, openView } from "../editor-view-kit";
import { registerBlockType } from "./block-type";

// A kind of block the editor has never heard of - a line that starts
// "%%% " is a margin note - added by one registration and nothing else:
// no file of the editor changes for it.

interface Tree {
  type: string;
  value?: string;
  children?: Tree[];
}

/** Which Markdown it is: a paragraph that is one line starting "%%% ". */
const remarkMarginNote: RemarkPluginRaw<undefined> = () => (tree) => {
  const root = tree as Tree;
  root.children = root.children?.map((node) => {
    const only = node.children?.length === 1 ? node.children[0] : null;
    return node.type === "paragraph" &&
      only?.type === "text" &&
      only.value?.startsWith("%%% ")
      ? { type: "marginNote", value: only.value.slice(4) }
      : node;
  });
};

/** What it is in the document, and how it goes back to Markdown. */
const marginNoteSchema = $nodeSchema("margin_note", () => ({
  content: "text*",
  group: "block",
  marks: "",
  parseDOM: [{ tag: 'p[data-type="margin-note"]' }],
  toDOM: () => ["p", { "data-type": "margin-note" }, 0],
  parseMarkdown: {
    match: (node) => node.type === "marginNote",
    runner: (state, node, type) => {
      state.openNode(type);
      if (node.value) state.addText(node.value as string);
      state.closeNode();
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "margin_note",
    runner: (state, node) => {
      state.addNode("html", undefined, `%%% ${node.textContent}`);
    },
  },
}));

/** How it is drawn. */
const marginNoteDrawn = $prose(
  () =>
    new Plugin({
      props: {
        decorations(state) {
          const drawn: Decoration[] = [];
          state.doc.forEach((node, pos) => {
            if (node.type.name === "margin_note")
              drawn.push(
                Decoration.node(pos, pos + node.nodeSize, {
                  class: "margin-note-drawn",
                }),
              );
          });
          return DecorationSet.create(state.doc, drawn);
        },
      },
    }),
);

let unregister = () => {};
afterEach(async () => {
  unregister();
  await closeViews();
});

const FILE = "before\n\n%%% a note in the margin\n\nafter";

it("a registered kind of block is read, drawn and written back, the editor unchanged", async () => {
  unregister = registerBlockType({
    name: "margin note",
    markdown: () => [$remark("remark-margin-note", () => remarkMarginNote)],
    node: () => [marginNoteSchema],
    draws: () => [marginNoteDrawn],
  });
  const t = await openView(FILE);
  // Read: the line is the new node, not a paragraph.
  expect(t.view.state.doc.child(1).type.name).toBe("margin_note");
  // Drawn.
  expect(t.view.dom.querySelector(".margin-note-drawn")?.textContent).toBe(
    "a note in the margin",
  );
  // Written back: untouched, byte for byte; edited, with its own syntax.
  expect(t.markdown()).toBe(FILE);
  t.caretAt("margin", 6);
  t.type("!");
  expect(t.markdown()).toBe("before\n\n%%% a note in the margin!\n\nafter");
});

it("without the registration, the same file is plain text", async () => {
  const t = await openView(FILE);
  expect(t.view.state.doc.child(1).type.name).toBe("paragraph");
  expect(t.view.dom.querySelector(".margin-note-drawn")).toBeNull();
  expect(t.markdown()).toBe(FILE);
});
