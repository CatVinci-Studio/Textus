import { $prose } from "@milkdown/kit/utils";
import { Plugin } from "@milkdown/kit/prose/state";
import {
  keyboardUp,
  nativeViewport,
  onNativeViewport,
} from "../platform/native-viewport";

/**
 * The keyboard come up under a tap brings the caret's line into view again,
 * and so does the keyboard growing while it is up (a suggestion bar over
 * it): the web view's own scroll counts the keyboard, not the format bar
 * riding on it (editor-scroll.ts does). The app's viewport snapshot says
 * how much the keyboard covers, the one place that is read.
 */
export const keyboardCaretPlugin = $prose(
  () =>
    new Plugin({
      view(view) {
        const covered = (viewport = nativeViewport()) =>
          viewport && keyboardUp(viewport) ? viewport.keyboard : 0;
        let was = covered();
        const told = onNativeViewport((viewport) => {
          const now = covered(viewport);
          if (now > was && view.hasFocus() && !view.composing)
            view.dispatch(view.state.tr.scrollIntoView());
          was = now;
        });
        return { destroy: told };
      },
    }),
);
