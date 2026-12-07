import { REVISION_DISPLAYS } from "../../../platform/prefs/SettingsContext";
import type { RevisionDisplay } from "../../../platform/prefs/settings-values";
import {
  marginViewBlocked,
  revisionDisplayName,
} from "../../ai/revision/revision-display";
import { Select } from "../../../ui/controls/Select";
import {
  TEXTUS_SOURCE,
  useInlineSources,
} from "../../../ui/registry/inline-sources";
import type { SettingsPageProps } from "../pages/types";
import { SettingRow } from "./controls";
import { SearchServiceSection, useSearchServiceStatus } from "./search-service";

/** How a pending rewrite shows; a view the window has no room for can't
 *  be picked. */
export function RevisionDisplayRow({
  t,
  settings,
  setSettings,
  phone,
  marginAvailable,
}: SettingsPageProps) {
  return (
    <SettingRow label={t.revisionDisplayLabel}>
      <Select
        className="settings-select"
        aria-label={t.revisionDisplayLabel}
        value={settings.revisionDisplay}
        onChange={(e) =>
          setSettings({ revisionDisplay: e.target.value as RevisionDisplay })
        }
      >
        {REVISION_DISPLAYS.map((mode) => (
          <option
            key={mode}
            value={mode}
            disabled={marginViewBlocked(mode, { phone, marginAvailable })}
          >
            {revisionDisplayName(t, mode)}
          </option>
        ))}
      </Select>
    </SettingRow>
  );
}

/** Where inline completion comes from: Textus AI or a plugin's source.
 *  No row while there is nothing to choose between. */
export function CompletionSourceRow({
  t,
  settings,
  setSettings,
}: SettingsPageProps) {
  const sources = useInlineSources();
  const chosen = settings.completionSource;
  if (sources.length === 0 && chosen === TEXTUS_SOURCE) return null;
  return (
    <SettingRow label={t.completionSourceLabel}>
      <Select
        className="settings-select"
        aria-label={t.completionSourceLabel}
        value={chosen}
        onChange={(e) => setSettings({ completionSource: e.target.value })}
      >
        <option value={TEXTUS_SOURCE}>Textus AI</option>
        {sources.map((source) => (
          <option key={source.key} value={source.key}>
            {source.label}
          </option>
        ))}
        {/* A plugin's source that is off now: kept, and nothing offered,
            until another is picked. */}
        {chosen !== TEXTUS_SOURCE && !sources.some((s) => s.key === chosen) && (
          <option value={chosen} disabled>
            {chosen.split("#")[0]}
          </option>
        )}
      </Select>
    </SettingRow>
  );
}

/** Research's search service, once its status is known. */
export function SearchServiceRow({ t }: SettingsPageProps) {
  const status = useSearchServiceStatus();
  return status && <SearchServiceSection t={t} status={status} />;
}
