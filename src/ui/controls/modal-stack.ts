import { pushKeyScope } from "../../platform/utils/keys/key-router";
import { focusQuietly } from "./focus-return";

/**
 * The modal dialogs open, innermost last. An open one has the window's
 * keys (a scope in the key router: no window shortcut runs behind it),
 * marks the root for the window bar to rest (window-bar.css), is a layer
 * Escape and Android's Back close (key-router.ts), and keeps the focus: a control
 * removed under it drops the focus to <body>, and the innermost dialog
 * takes it back as its content changes - not at the next key.
 */

const open: HTMLElement[] = [];

function mark() {
  document.documentElement.toggleAttribute("data-modal-open", open.length > 0);
}

/** Opens `dialog` over the window; `close` is its way out (Escape the
 *  page left alone, Android's Back). Returns its removal. */
export function openModal(dialog: HTMLElement, close: () => void): () => void {
  open.push(dialog);
  mark();
  const unscope = pushKeyScope({ owns: () => true, close, modal: true });
  const keep = new MutationObserver(() => {
    if (open.at(-1) !== dialog) return;
    const at = document.activeElement;
    if (!at || at === document.body || !at.isConnected) focusQuietly(dialog);
  });
  keep.observe(dialog, { childList: true, subtree: true });
  return () => {
    keep.disconnect();
    unscope();
    const at = open.indexOf(dialog);
    if (at >= 0) open.splice(at, 1);
    mark();
  };
}
