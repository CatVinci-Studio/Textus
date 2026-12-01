import type { EditorView } from "@milkdown/kit/prose/view";
import { isMobileApp } from "../platform/capabilities";
import { hardwareKeyboard, keyboardUp } from "../platform/native-viewport";
import { inPlace } from "../engine/controls/focus-return";

/**
 * Whether the app may give an editor the keys on its own (a jump, a tab
 * brought to the front): always, but on a phone or tablet only while its
 * keyboard is up or a hardware one is connected. With neither a document
 * is read first; a tap in the text brings the keyboard.
 */
export const mayTakeKeys = (): boolean =>
  !isMobileApp || hardwareKeyboard() || keyboardUp();

/** The keys given to `view` with its page where the reader has it, and
 *  `before` (a caret set) run inside the same hold: WebKit scrolls an
 *  editor to its caret as it takes the focus, now or a frame on, and its
 *  scroll owner takes that back until the reader's next input. */
export function takeKeys(view: EditorView, before?: () => void): void {
  inPlace(view.dom, () => {
    before?.();
    if (mayTakeKeys()) view.focus();
  });
}
