import { Plugin } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

/** Dev-only: the editor's view on `window.__pmView`, for poking at caret
 *  bugs from a console and for the flow tests. */
export const devViewHandlePlugin = $prose(
  () =>
    new Plugin({
      view(editorView) {
        if (import.meta.env.DEV)
          (window as Window & { __pmView?: EditorView }).__pmView = editorView;
        return {};
      },
    }),
);
