import { nativeFiles } from "./native-files";
import { isMobileApp } from "./capabilities";
import {
  applyNativeViewport,
  nativeViewport,
  NATIVE_VIEWPORT_EVENT,
  onNativeViewport,
} from "./native-viewport";

/**
 * Stops iOS WebKit zooming into a sub-16px field on focus and staying
 * zoomed. maximum-scale does only that on iOS; pinch-to-zoom stays. The
 * page still covers the screen edge to edge, with the app's insets
 * (native-viewport.ts); until the app has spoken the stylesheets read
 * env(), which WebKit fills in itself.
 */
export function installMobileViewport(): void {
  if (!isMobileApp) return;
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute(
      "content",
      "width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover",
    );
  onNativeViewport((viewport) => applyNativeViewport(viewport));
  const told = nativeViewport();
  if (told) applyNativeViewport(told);
  // A page the app didn't tell before its first script (one served from a
  // development server) asks.
  else void askNativeViewport();
}

async function askNativeViewport(): Promise<void> {
  const state = await nativeFiles.viewState().catch(() => null);
  if (!state || nativeViewport()) return;
  window.__textusNative = state;
  window.dispatchEvent(new Event(NATIVE_VIEWPORT_EVENT));
}
