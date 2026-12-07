import { fill } from "../../../platform/i18n/fill";
import SERVICE_LIST from "../../../platform/prefs/search-services.json";
import { useEffect, useState } from "react";
import { explainError } from "../../../platform/utils/error-explain";
import {
  SEARCH_SERVICES,
  useSettings,
  type SearchService,
} from "../../../platform/prefs/SettingsContext";
import { type Strings, type TextKey } from "../../../platform/i18n/strings";
import {
  notifyWebSearchSetup,
  useWebSearchStatus,
} from "../../ai/provider-catalog";
import { auth } from "../../../platform/ipc";
import { Select } from "../../../ui/controls/Select";
import { SecretInput, SettingRow, VERBATIM_INPUT } from "./controls";

/** Settings › Textus AI › Web search: the service Textus searches with when
 *  the model has none of its own, and its key. */

/** A search service's name as the UI shows it - brand names, but for the
 *  ones with a name of their own in Chinese, and Automatic. */
function searchServiceName(t: Strings, id: string): string {
  if (id === "auto") return t.searchServiceAuto;
  const entry = entryOf(id);
  if (!entry) return id;
  return entry.nameKey ? t[entry.nameKey as TextKey] : entry.name;
}

const entryOf = (id: string) =>
  (
    SERVICE_LIST as {
      id: string;
      name: string;
      nameKey?: string;
      key?: string;
    }[]
  ).find((entry) => entry.id === id);

/** Whether the search service is worth a row: the model can't search by
 *  itself, or a service was chosen before. */
function searchServiceMatters(
  status: ReturnType<typeof useWebSearchStatus>,
  chosen: SearchService,
): status is NonNullable<typeof status> {
  return !!status && !(status.native && chosen === "auto");
}

type MatteringStatus = NonNullable<ReturnType<typeof useWebSearchStatus>>;

/** The search service's status where Settings shows it, else null. The page
 *  reads it once and hands it to the section: two readers each load their own
 *  status, and while one had answered the other had not, the group was drawn
 *  with nothing in it. */
export function useSearchServiceStatus(): MatteringStatus | null {
  const { settings } = useSettings();
  const status = useWebSearchStatus();
  return searchServiceMatters(status, settings.searchService) ? status : null;
}

/** Settings › Textus AI › Search service: what web_search uses when the chat
 *  model can't search itself. Shown only when that matters, or when a service
 *  was chosen before. */
export function SearchServiceSection({
  t,
  status,
}: {
  t: Strings;
  status: MatteringStatus;
}) {
  const { settings, setSettings } = useSettings();
  const chosen = settings.searchService;
  const hint = status.native
    ? t.searchServiceNativeHint
    : status.service
      ? fill(t.searchServiceSendsTo, {
          name: searchServiceName(t, status.service),
        })
      : t.searchServiceNone;
  const keyId = entryOf(chosen)?.key;
  return (
    <>
      <SettingRow label={t.searchServiceLabel} hint={hint}>
        <Select
          className="settings-select"
          aria-label={t.searchServiceLabel}
          value={chosen}
          onChange={(e) =>
            setSettings({ searchService: e.target.value as SearchService })
          }
        >
          {SEARCH_SERVICES.map((id) => (
            <option key={id} value={id}>
              {searchServiceName(t, id)}
            </option>
          ))}
        </Select>
      </SettingRow>
      {keyId && (
        <SearchKeyRow
          key={keyId}
          t={t}
          keyId={keyId}
          name={searchServiceName(t, chosen)}
        />
      )}
      {chosen === "searxng" && (
        <SettingRow label={t.searxngUrlLabel}>
          <input
            type="url"
            {...VERBATIM_INPUT}
            className="tx-input settings-text-input"
            aria-label={t.searxngUrlLabel}
            placeholder="https://searx.example.org"
            value={settings.searxngUrl}
            onChange={(e) => setSettings({ searxngUrl: e.target.value })}
          />
        </SettingRow>
      )}
    </>
  );
}

/** A search service's key, saved with the AI providers' keys, never in
 *  Settings. */
function SearchKeyRow({
  t,
  keyId,
  name,
}: {
  t: Strings;
  keyId: string;
  name: string;
}) {
  const [saved, setSaved] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const label = fill(t.apiKeyLabelTemplate, { name });
  useEffect(() => {
    let live = true;
    auth
      .providerApiKeyStatus(keyId)
      .then((ok) => {
        if (live) setSaved(ok);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [keyId]);
  async function save() {
    if (!input.trim()) return;
    try {
      await auth.setProviderApiKey(keyId, input.trim());
      setError(null);
      setInput("");
      setSaved(true);
      notifyWebSearchSetup();
    } catch (err) {
      setError(explainError(err, t));
    }
  }
  async function clear() {
    try {
      await auth.clearProviderApiKey(keyId);
      setError(null);
      setSaved(false);
      notifyWebSearchSetup();
    } catch (err) {
      setError(explainError(err, t));
    }
  }
  return (
    <SettingRow label={label} error={error}>
      <SecretInput
        t={t}
        label={label}
        saved={saved}
        value={input}
        onChange={setInput}
        onSave={save}
        onClear={clear}
      />
    </SettingRow>
  );
}
