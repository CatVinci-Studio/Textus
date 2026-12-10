import { hasSystemBack } from "../../platform/capabilities";
import { nativeFiles } from "../../platform/native-files";
import { closeLayer } from "../../platform/utils/keys/key-router";

const closers: (() => boolean)[] = [];

/** `close` runs on Android's Back when no layer is open, newest first; it
 *  answers whether it closed something (a pushed-in sidebar). Returns the
 *  undo. */
export function onBack(close: () => boolean): () => void {
  closers.push(close);
  return () => {
    const at = closers.indexOf(close);
    if (at !== -1) closers.splice(at, 1);
  };
}

/**
 * Android's Back: the innermost layer open closes (a dialog, a sheet, a
 * menu, the find bar: the window's one layer stack, key-router.ts), else
 * the newest closer's part; false when there was nothing.
 */
export function back(): boolean {
  return closeLayer() || [...closers].reverse().some((close) => close());
}

/** Tauri's back-button event, on Android: with nothing left open, Textus
 *  goes to the background. */
export function installBack(): void {
  if (!hasSystemBack) return;
  nativeFiles.onBack(() => {
    if (!back()) nativeFiles.toBackground();
  });
}
