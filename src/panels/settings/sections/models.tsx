import type { SettingsPageProps } from "../pages/types";
import { SettingsGroup } from "../pages/SettingsGroup";
import { AiOffFence } from "../pages/AiOffFence";
import { ToggleRow } from "./controls";
import { useProviderCatalog } from "../../ai/provider-catalog";
import { useSettings } from "../../../platform/prefs/SettingsContext";
import type { Strings } from "../../../platform/i18n/strings";
import { AI_NAME } from "../../../platform/i18n/names";
import { localizedLabel } from "../../ai/provider-connection";
import { writingProviderOf } from "../../../platform/prefs/settings-types";
import { ImageModelSection } from "./image-model";
import { AgentModelSection, WritingModelSection } from "./agent";
import { Select } from "../../../ui/controls/Select";
import { useTextusAi } from "../../ai/TextusAiSwitch";
import { Connect } from "./connect";
import { ProvidersGroup } from "./providers-group";
import { orderProviders } from "../../ai/provider-order";
import { canGenerateImages } from "../../../platform/capabilities";

/** Textus AI's own switch: in reach while the rest of its pages is off. */
export function TextusAiRow({ t }: SettingsPageProps) {
  const ai = useTextusAi();
  return (
    <ToggleRow
      label={AI_NAME}
      help={t.textusAiSwitchHelp}
      checked={ai.on}
      onChange={ai.set}
    />
  );
}

/**
 * The model each use takes - chat, writing help, images - on one row each:
 * its provider and its model together; then the providers, to sign in to
 * one. A provider not connected yet has a Connect… beside its row that
 * selects it in the list below. With Textus AI off it shows dimmed.
 */
export function ModelsRows(props: SettingsPageProps) {
  const { t, settings } = props;
  return (
    <AiOffFence off={!settings.textusAi} t={t} note={false}>
      <ModelChoices t={t} />
      <ProvidersGroup {...props} />
    </AiOffFence>
  );
}

/** The model each use takes, a row each: one group over nothing else. */
function ModelChoices({ t }: { t: Strings }) {
  const { settings } = useSettings();
  const writing = writingProviderOf(settings);
  return (
    <SettingsGroup title={t.modelChoiceGroup}>
      <AgentModelSection
        t={t}
        rowLabel={t.modelUseChat}
        lead={<ProviderChoice t={t} use="chat" />}
        trail={<Connect t={t} provider={settings.aiProvider} />}
      />
      <WritingModelSection
        t={t}
        rowLabel={t.modelUseWriting}
        lead={<ProviderChoice t={t} use="writing" />}
        trail={<Connect t={t} provider={writing} />}
      />
      {canGenerateImages && <ImageModelSection t={t} />}
    </SettingsGroup>
  );
}

/** Which provider a use takes: the chat's own, or writing's - which may
 *  follow the chat's. */
function ProviderChoice({ t, use }: { t: Strings; use: "chat" | "writing" }) {
  const { settings, setSettings } = useSettings();
  const catalog = useProviderCatalog();
  const label = use === "chat" ? t.chatProviderLabel : t.writingProviderLabel;
  const value = use === "chat" ? settings.aiProvider : settings.writingProvider;
  return (
    <Select
      className="settings-select"
      aria-label={label}
      value={value}
      onChange={(e) =>
        setSettings(
          use === "chat"
            ? { aiProvider: e.target.value }
            : { writingProvider: e.target.value },
        )
      }
    >
      {use === "writing" && <option value="">{t.followChatProvider}</option>}
      {orderProviders(catalog).map((entry) => (
        <option key={entry.id} value={entry.id}>
          {localizedLabel(entry, t)}
        </option>
      ))}
    </Select>
  );
}
