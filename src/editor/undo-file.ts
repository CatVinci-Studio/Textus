import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { editorViewCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { undoFiles } from "../platform/ipc-files";
import { UNDO_FILE_BYTES } from "../platform/bindings/files";
import { fnv1a } from "../platform/utils/hash";
import {
  historyOf,
  readHistory,
  takeHistory,
  writeHistory,
} from "./left-history";
import { onLetGo } from "./tab-left";
import { openedFromCtx } from "./opened-from";

// A document's undo history outlives its tab, like Vim's undofile: written
// as its tab lets go of it, and taken as it stands (left-history.ts) when
// the document is opened at the same text again.

/** What the text is known by: the history is used only at this text.
 *  Hashed as the tree is walked, never copied whole: it runs as each tab
 *  comes to the front and leaves. */
export function docHash(doc: ProseNode): string {
  let h = fnv1a("doc");
  const feed = (part: string) => (h = fnv1a(part + "\u0000", h));
  const attrs = (a: object) => {
    // A column's dragged width isn't the file's text (table-widths.ts).
    if ("colwidth" in a) a = { ...a, colwidth: null };
    if (Object.keys(a).length > 0) feed(JSON.stringify(a));
  };
  doc.descendants((node) => {
    feed(node.type.name + "/" + node.childCount);
    attrs(node.attrs);
    if (node.text) feed(node.text);
    for (const mark of node.marks) {
      feed(mark.type.name);
      attrs(mark.attrs);
    }
  });
  return h.toString(36);
}

const undoFileKey = new PluginKey("undo-file");

/** Each editor's document and history as it opened, or as it took them
 *  from the file: unchanged since, its history has nothing new to keep. */
const opened = new WeakMap<
  EditorView,
  { doc: ProseNode; done: unknown; undone: unknown }
>();
const markOpened = (view: EditorView) => {
  const at = historyOf(view.state)?.at;
  opened.set(view, {
    doc: view.state.doc,
    done: at?.done,
    undone: at?.undone,
  });
};

/** What the editor's history still needs written to its file as it goes:
 *  the hash of the text it is kept for, or null when the file has it
 *  already (or the editor keeps no files). Hashed only when it changed. */
export function unwrittenOf(ctx: Ctx): string | null {
  const view = ctx.get(editorViewCtx);
  const was = opened.get(view);
  if (!was) return null;
  const at = historyOf(view.state)?.at;
  if (!at || at.done.eventCount + at.undone.eventCount === 0) return null;
  const unchanged =
    was.doc === view.state.doc &&
    was.done === at.done &&
    was.undone === at.undone;
  if (unchanged) return ctx.get(openedFromCtx.key)?.unwritten ?? null;
  return docHash(view.state.doc);
}

// What a tab kept and lets go is written here: on its close, the window's,
// or when its kept state no longer fits (tab-left.ts) - never as it merely
// leaves the front, and only when something changed.
onLetGo(({ path, history, unwritten }) => {
  if (!path || !history || !unwritten) return;
  void undoFiles
    .save(path, unwritten, writeHistory(history, UNDO_FILE_BYTES))
    .catch((err: unknown) => console.error("[undo-file] save:", err));
});

/** Gives a document its undo history back when it opens at the same text
 *  as the file was written for. Nothing for a draft with no file. */
export function createUndoFilePlugin(docPath: () => string | null) {
  return $prose(
    (ctx) =>
      new Plugin({
        key: undoFileKey,
        view(view) {
          markOpened(view);
          const path = docPath();
          const doc = view.state.doc;
          // The tab's last editor left its history here already.
          if (path && !ctx.get(openedFromCtx.key))
            void undoFiles
              .load(path, docHash(doc))
              .then((kept) => {
                // Only before anything has happened here.
                const left = kept && readHistory(kept);
                if (!left || view.isDestroyed || view.state.doc !== doc) return;
                const tr = takeHistory(view.state, left);
                if (!tr) return;
                view.dispatch(tr);
                markOpened(view);
              })
              .catch((err: unknown) => console.error("[undo-file] read:", err));
          return {};
        },
      }),
  );
}
