import type { Ctx } from "@milkdown/kit/ctx";
import { editorViewCtx } from "@milkdown/kit/core";
import {
  emitPluginEvent,
  getActiveDocument,
  pluginsListen,
} from "../../../panels/plugins/app-bridge";
import { selectionText } from "../../../panels/plugins/contributions/editor-text";
import {
  takeChangeSource,
  type ChangeSource,
} from "../../../editor/change-source";
import { cachedDocument } from "../../../editor/markdown/doc-markdown";
import { PLUGIN_SELECTION_REST_MS } from "../../../platform/utils/timing";

/**
 * What the document in front tells plugins as the user works: only for the
 * active tab, only when a plugin listens, and the selection once it settles.
 */

/** The editor's (already debounced) report of an edit. The source is taken
 *  either way, so a background tab's edits aren't told when it comes front. */
export function documentChangedForPlugins(
  active: boolean,
  path: string | null,
  ctx: Ctx,
): void {
  tellDocumentChange(
    active,
    path,
    takeChangeSource(ctx.get(editorViewCtx).state),
  );
}

/** A change to the document, as any of its views reports it. */
export function tellDocumentChange(
  active: boolean,
  path: string | null,
  source: ChangeSource,
): void {
  if (active && pluginsListen("documentChange"))
    emitPluginEvent("documentChange", { path, source });
  if (active && source === "user" && pluginsListen("activity"))
    emitPluginEvent("activity", { kind: "typing" });
}

let selectionTimer: ReturnType<typeof setTimeout> | null = null;

export function selectionChangedForPlugins(active: boolean, ctx: Ctx): void {
  if (!active || !pluginsListen("selection")) return;
  if (selectionTimer) clearTimeout(selectionTimer);
  selectionTimer = setTimeout(() => {
    selectionTimer = null;
    try {
      const state = ctx.get(editorViewCtx).state;
      const index = state.selection.$head.index(0);
      emitPluginEvent("selection", {
        text: selectionText(state),
        empty: state.selection.empty,
        block: cachedDocument(ctx, state.doc).blocks[index]?.id ?? null,
        ...(getActiveDocument()?.cursor() ?? {}),
      });
    } catch {
      /* the editor went away */
    }
  }, PLUGIN_SELECTION_REST_MS);
}
