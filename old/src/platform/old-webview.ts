/**
 * Android draws Textus with the system's WebView, which updates from the app
 * store apart from Android itself. One that stopped updating (a phone
 * without Google Play, or with updates turned off) can be years old. Below
 * Chromium 105 `:has()` and container queries are missing, which the whole
 * layout uses (docs/dev/webview-support.md), so the app says to update
 * instead of starting half-drawn or crashing.
 */
export const OLDEST_CHROMIUM = 105;

/** The WebView's version when it is an Android one older than we support. */
export function tooOldAndroidWebView(
  userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent,
): string | null {
  if (!/android/i.test(userAgent)) return null;
  const version = /Chrome\/(\d+)[\d.]*/.exec(userAgent);
  if (!version) return null;
  return Number(version[1]) < OLDEST_CHROMIUM
    ? version[0].slice("Chrome/".length)
    : null;
}
