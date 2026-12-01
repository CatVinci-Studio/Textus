import { $prose } from "@milkdown/kit/utils";
import { Plugin } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { keyboardUp, onNativeViewport } from "../platform/native-viewport";

/**
 * The keyboard come up under a tap brings the caret's line into view again,
 * and so does the page shrinking further while it is up (a suggestion bar):
 * the web view's own scroll counts the keyboard, not the format bar riding
 * on it (editor-scroll.ts does). The app says the keyboard is up and the
 * window says its new height, in either order: each brings the caret.
 */
export const keyboardCaretPlugin = $prose(
  () =>
    new Plugin({
      view(view) {
        let height = window.innerHeight;
        let wasUp = keyboardUp();
        const bring = (v: EditorView) => {
          if (v.hasFocus() && !v.composing)
            v.dispatch(v.state.tr.scrollIntoView());
        };
        const told = onNativeViewport((viewport) => {
          const up = keyboardUp(viewport);
          if (up && !wasUp) bring(view);
          wasUp = up;
        });
        const resized = () => {
          const shorter = window.innerHeight < height;
          height = window.innerHeight;
          if (shorter && keyboardUp()) bring(view);
        };
        window.addEventListener("resize", resized);
        return {
          destroy() {
            told();
            window.removeEventListener("resize", resized);
          },
        };
      },
    }),
);
