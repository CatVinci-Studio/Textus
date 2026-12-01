/** What Android's app tells its own page (src-tauri/android/MainActivity.kt):
 *  set before the page's first script and again with each change, then
 *  `textus-insets` or `textus-font-scale` dispatched. A value the page reads,
 *  not an object on the window that frames could call: what the page asks
 *  of the app goes through the textus-files plugin's commands. */
export interface AndroidView {
  /** The status bar's, the navigation bar's and the cutout's room, in CSS
   *  px. */
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** The system's font size, as a factor (1 by default, up to 2): Interface
   *  Size follows it (theme/system-text-size.ts). */
  fontScale: number;
}

declare global {
  interface Window {
    __textusAndroid?: AndroidView;
  }
}

export function androidView(): AndroidView | null {
  return window.__textusAndroid ?? null;
}
