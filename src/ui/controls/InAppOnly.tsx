import type { Strings } from "../../platform/i18n/strings";
import "./InAppOnly.css";

/** Where the playground sends a visitor for the app itself. */
export const DOWNLOAD_URL = "https://textus.md";

/**
 * One line in the playground where the app has a feature a web page can't
 * give: what it is (when the place doesn't already say), "available in the
 * app", and the download link. The window's link guard opens the link.
 */
export function InAppOnly({ t, label }: { t: Strings; label?: string }) {
  return (
    <span className="in-app-only">
      {label && <span className="in-app-only-label">{label}</span>}
      <span className="in-app-only-note">{t.playgroundInApp}</span>
      <a className="in-app-only-link" href={DOWNLOAD_URL}>
        {t.playgroundDownload}
      </a>
    </span>
  );
}
