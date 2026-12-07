/**
 * What the iOS or Android app says about the page's window: the room the
 * system's bars take, what the on-screen keyboard covers, whether a hardware
 * keyboard is connected, the system's text size. Only the app knows these;
 * the page reads them here and nowhere else.
 *
 * The app sets `window.__textusNative` before the page's first script where
 * it can, and again on every change, then dispatches `textus-native`, after
 * it has given the web view its new size. Same shape as
 * NativeViewport.swift's `snapshot()` and MainActivity.kt's `viewState()`.
 */
export interface NativeViewport {
  /** What the status bar, the camera's cutout, the home indicator or the
   *  navigation bar take at each edge, in CSS px. */
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** How much of the page's height the docked on-screen keyboard covers,
   *  in CSS px: 0 while it is down, floating or split. */
  keyboard: number;
  /** A keyboard connected (an iPad's, a Bluetooth one): no on-screen one
   *  comes up for it, so the page can't tell. */
  hardwareKeyboard: boolean;
  /** The system's text size as a factor of its default (1). */
  fontScale: number;
}

declare global {
  interface Window {
    __textusNative?: NativeViewport;
  }
}

export const NATIVE_VIEWPORT_EVENT = "textus-native";

export function nativeViewport(): NativeViewport | null {
  return (typeof window !== "undefined" && window.__textusNative) || null;
}

/** Calls `listener` with each snapshot the app sends; returns a stop. */
export function onNativeViewport(
  listener: (viewport: NativeViewport) => void,
): () => void {
  const told = () => {
    const viewport = nativeViewport();
    if (viewport) listener(viewport);
  };
  window.addEventListener(NATIVE_VIEWPORT_EVENT, told);
  return () => window.removeEventListener(NATIVE_VIEWPORT_EVENT, told);
}

/** Whether the on-screen keyboard is up. A hardware keyboard's shortcut
 *  strip, docked like one, is not. */
export function keyboardUp(viewport = nativeViewport()): boolean {
  return !!viewport && viewport.keyboard > 0 && !viewport.hardwareKeyboard;
}

export function hardwareKeyboard(): boolean {
  return nativeViewport()?.hardwareKeyboard === true;
}

/** Runs `then` once the keyboard is down: at once if it is. Returns a
 *  cancel. */
export function whenKeyboardDown(then: () => void): () => void {
  if (!keyboardUp()) {
    then();
    return () => {};
  }
  const stop = onNativeViewport((viewport) => {
    if (keyboardUp(viewport)) return;
    stop();
    then();
  });
  return stop;
}

const SIDES = ["top", "right", "bottom", "left"] as const;

/** The snapshot on the root: the insets as --native-safe-* (the bottom one
 *  0 under the keyboard, which covers the home indicator and the navigation
 *  bar) and `keyboard-up` for the page's foot to sit on the keyboard. */
export function applyNativeViewport(
  viewport: NativeViewport,
  root = document.documentElement,
): void {
  const up = keyboardUp(viewport);
  for (const side of SIDES) {
    const px = side === "bottom" && viewport.keyboard > 0 ? 0 : viewport[side];
    root.style.setProperty(`--native-safe-${side}`, `${px}px`);
  }
  root.classList.toggle("keyboard-up", up);
}
