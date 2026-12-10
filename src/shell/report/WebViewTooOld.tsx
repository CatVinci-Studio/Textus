import { loadSettings } from "../../platform/prefs/SettingsContext";
import { resolveStrings } from "../../platform/i18n/strings";
import { fill } from "../../platform/i18n/fill";
import { OLDEST_CHROMIUM } from "../../platform/old-webview";
import "./AppErrorBoundary.css";

/** In place of the app on an Android WebView too old to draw it
 *  (platform/old-webview.ts): what to update, and from where. */
export function WebViewTooOld({ version }: { version: string }) {
  const t = resolveStrings(loadSettings().language);
  return (
    <div className="app-error" role="alert">
      <h1>{t.webViewTooOldTitle}</h1>
      <p className="app-error-detail">
        {fill(t.webViewTooOldBody, {
          version,
          needed: String(OLDEST_CHROMIUM),
        })}
      </p>
      <div className="app-error-actions">
        <button
          type="button"
          className="app-error-reload"
          onClick={() => window.location.reload()}
        >
          {t.appErrorReload}
        </button>
      </div>
    </div>
  );
}
