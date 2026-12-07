// What plugins add to the editor registers with the editor itself, before
// any editor is made: nothing of it rides in the window's first load.
import "../../panels/plugins/contributions/editor-extensions";
import type { Editor } from "@milkdown/kit/core";
import { withEditorCore } from "../../editor/editor-extensions";
import {
  withAiPlugins,
  type PendingEditCallbacks,
} from "../../panels/ai/editor-plugins";
import { pluginCodeBlocks } from "./plugins/plugin-code-blocks";
import { pluginDecorations } from "./plugins/plugin-decorations";
import { pluginDiagnostics } from "./plugins/plugin-diagnostics";
import { pluginSyntax } from "./plugins/plugin-syntax";
import { pluginVisible } from "./plugins/plugin-visible";
import type { ReviewNote } from "../../panels/ai/margin/review-notes-plugin";
import type { Settings } from "../../platform/prefs/SettingsContext";
import type { TourAi } from "../../platform/utils/events";

export type { PendingEditCallbacks };

/**
 * The editor's full feature set, in load order. Built once at mount, so
 * `settings` is a live ref and `pendingEdits` callbacks are ref-indirected.
 */
export function withEditorExtensions(
  editor: Editor,
  settings: { readonly current: Settings },
  docPath: { readonly current: string | null },
  pendingEdits: PendingEditCallbacks,
  /** Hands the Quick Ask widget's container over as it mounts and
   *  unmounts; ref-indirected like `pendingEdits`. */
  quickAskWidget: {
    onMount: (el: HTMLElement) => void;
    onUnmount: (el: HTMLElement) => void;
  },
  /** The tour's AI while this is its practice tab, else null. */
  tour: { readonly current: TourAi | null },
  /** A pasted image failed to save: the localized message to show. */
  onImagePasteError: () => string,
  requestImageName: (stem: string, extension: string) => Promise<string | null>,
  /** The review notes' callbacks, ref-indirected like `pendingEdits`. */
  reviewNotes: {
    onChange: (notes: ReviewNote[]) => void;
    onBadge: (id: string, el: HTMLElement) => void;
  } = { onChange: () => {}, onBadge: () => {} },
): Editor {
  return withAiPlugins(
    withEditorCore(editor, {
      settings,
      docPath,
      onImagePasteError,
      requestImageName,
    }),
    { settings, docPath, pendingEdits, quickAskWidget, tour, reviewNotes },
  )
    .use(pluginCodeBlocks(docPath))
    .use(pluginDecorations(docPath))
    .use(pluginDiagnostics(docPath))
    .use(pluginSyntax)
    .use(pluginVisible);
}
