import type { ReactNode } from "react";
import type { Strings } from "../../../platform/i18n/strings";
import { SettingsIndexing } from "../indexing";
import "./ai-off.css";

/**
 * A Textus AI page while Textus AI is off: its rows still show, dimmed and
 * untouchable (a disabled fieldset takes every control in it), and drawn as
 * for the search index, so nothing in them fetches or signs in. One line says
 * why. Textus AI on, the page is drawn as it is.
 */
export function AiOffFence({
  off,
  t,
  note = true,
  children,
}: {
  off: boolean;
  t: Strings;
  /** The Models page says it with its own switch instead. */
  note?: boolean;
  children: ReactNode;
}) {
  if (!off) return <>{children}</>;
  return (
    <>
      {note && (
        <p className="tx-list-note settings-ai-off-note">{t.textusAiOffPage}</p>
      )}
      <SettingsIndexing.Provider value>
        <fieldset className="settings-ai-off" disabled>
          {children}
        </fieldset>
      </SettingsIndexing.Provider>
    </>
  );
}
