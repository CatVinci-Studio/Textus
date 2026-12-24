import {
  editorStateOptionsCtx,
  editorStateTimerCtx,
  ParserReady,
} from "@milkdown/kit/core";
import { createTimer, type MilkdownPlugin } from "@milkdown/kit/ctx";
import { isHistoryTransaction } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import {
  type EditorState,
  Plugin,
  type Transaction,
} from "@milkdown/kit/prose/state";
import { columnResizingPluginKey } from "@milkdown/kit/prose/tables";
import { ReplaceStep, Transform } from "@milkdown/kit/prose/transform";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { onFlush } from "../../platform/storage/pending-writes";
import { BATCH_WRITE_MS } from "../../platform/utils/timing";
import { openedFromCtx } from "../opened-from";
import {
  cellsToSize,
  type SizedTable,
  sizedTables,
} from "./table-widths-match";
import { keepTableWidths, keptTableWidths } from "./table-widths-store";

/**
 * Dragged column widths, remembered on this device by document: Markdown
 * has no place for them, so the file never says them. They are in the
 * document the editor opens with, not put in afterwards - no change to
 * save or to undo - and written down as they change, however they do (a
 * drag, its undo, a column taken out).
 */

function size<T extends Transform>(tr: T, kept: readonly SizedTable[]): T {
  for (const { pos, attrs } of cellsToSize(tr.doc, kept))
    tr.setNodeMarkup(pos, null, attrs);
  return tr;
}

const WidthsGiven = createTimer("TableWidthsGiven");

/** Gives the document its widths before the editor's state is made. One
 *  the tab's last editor left has its own. */
export const tableWidthsOnOpen =
  (path: () => string | null): MilkdownPlugin =>
  (ctx) => {
    ctx.record(WidthsGiven);
    ctx.update(editorStateTimerCtx, (timers) => timers.concat(WidthsGiven));
    return async () => {
      await ctx.wait(ParserReady);
      const where = path();
      const kept =
        where && !ctx.get(openedFromCtx.key) ? keptTableWidths(where) : [];
      if (kept.length)
        ctx.update(editorStateOptionsCtx, (before) => (options) => {
          const made = before(options);
          return made.doc
            ? { ...made, doc: size(new Transform(made.doc), kept).doc }
            : made;
        });
      ctx.done(WidthsGiven);
      return () => {
        ctx.clearTimer(WidthsGiven);
      };
    };
  };

/** Whether `tr` puts a whole table in: a document read again from disk,
 *  an edit made for the writer, source mode's text coming back. Written as
 *  Markdown, it has no widths. */
function putsTable(tr: Transaction): boolean {
  return tr.steps.some((step) => {
    if (!(step instanceof ReplaceStep)) return false;
    let found = false;
    step.slice.content.descendants((node) => {
      found ||= node.type.spec.tableRole === "table";
      return !found && !node.isTextblock;
    });
    return found;
  });
}

const same = (a: readonly SizedTable[], b: readonly SizedTable[] | null) =>
  JSON.stringify(a) === JSON.stringify(b);

class Keeper {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private where: string | null;
  /** What is stored for it; null when what is should be written again. */
  private known: SizedTable[] | null;
  private doc: ProseNode;
  private readonly stopFlush: () => void;

  constructor(
    private readonly view: EditorView,
    private readonly path: () => string | null,
  ) {
    this.where = path();
    this.doc = view.state.doc;
    // Opened with none of its tables found (another version of the file),
    // the widths stay stored till one here has some. Found, how it is told
    // from the others may have changed (a second table with its header).
    const found = sizedTables(this.doc);
    const stored = this.where ? keptTableWidths(this.where) : [];
    this.known = found.length && !same(found, stored) ? null : found;
    this.stopFlush = onFlush(() => this.write());
  }

  update(view: EditorView, before: EditorState) {
    if (view.state.doc === before.doc) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.write(), BATCH_WRITE_MS);
  }

  private write() {
    clearTimeout(this.timer);
    const { state } = this.view;
    const where = this.path();
    if (state.doc === this.doc && where === this.where) return;
    // Mid-drag the columns are only held: the drop is what is kept.
    if (columnResizingPluginKey.getState(state)?.dragging) return;
    const tables = sizedTables(state.doc);
    // Saved under another name, the same widths go there too.
    const moved = where !== this.where && tables.length > 0;
    if (where && (moved || !same(tables, this.known)))
      keepTableWidths(where, tables);
    // A draft's wait for its first file.
    if (!where && tables.length) return;
    this.where = where;
    this.doc = state.doc;
    this.known = tables;
  }

  destroy() {
    this.write();
    this.stopFlush();
  }
}

/** Writes the widths down, and carries them over a table written again. */
export const tableWidthsKept = (path: () => string | null) =>
  $prose(
    () =>
      new Plugin({
        view: (view) => new Keeper(view, path),
        appendTransaction(trs, before, state) {
          if (!trs.some((tr) => !isHistoryTransaction(tr) && putsTable(tr)))
            return null;
          const tr = size(state.tr, sizedTables(before.doc));
          return tr.docChanged ? tr : null;
        },
      }),
  );
