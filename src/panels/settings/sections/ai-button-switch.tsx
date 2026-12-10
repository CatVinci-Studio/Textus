import { useSettings } from "../../../platform/prefs/SettingsContext";
import type { Strings } from "../../../platform/i18n/strings";
import {
  isAiButton,
  presetChoices,
  roomForAiButton,
  setAiButton,
} from "../../ai/chat/quick-ask/ai-presets";
import { SettingsGroup } from "../pages/SettingsGroup";
import { ToggleRow } from "./controls";

/** A skill's "Show as a button": on, it joins the AI's one-click buttons
 *  (after the presets); off at the most buttons there are room for. */
export function ShowAsButton({
  t,
  name,
  label,
}: {
  t: Strings;
  name: string;
  label: string;
}) {
  const { settings, setSettings } = useSettings();
  const on = isAiButton(settings, name);
  return (
    <label className="settings-skill-button">
      <span className="tx-truncate" aria-hidden="true">
        {t.skillShowAsButton}
      </span>
      <input
        type="checkbox"
        className="tx-switch"
        role="switch"
        aria-label={`${label}: ${t.skillShowAsButton}`}
        checked={on}
        disabled={!on && !roomForAiButton(settings)}
        onChange={(e) =>
          setSettings(setAiButton(settings, name, e.target.checked))
        }
      />
    </label>
  );
}

/** The presets every writer starts with, each shown or not. */
export function AiButtonsGroup({ t }: { t: Strings }) {
  const { settings, setSettings } = useSettings();
  return (
    <SettingsGroup title={t.aiButtonsGroup}>
      {presetChoices(t).map(({ id, label }) => (
        <ToggleRow
          key={id}
          label={label}
          checked={isAiButton(settings, id)}
          onChange={(on) => setSettings(setAiButton(settings, id, on))}
        />
      ))}
    </SettingsGroup>
  );
}
