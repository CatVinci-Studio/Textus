import type { SettingsPageProps } from "./types";
import { SettingsGroup } from "./SettingsGroup";
import { AiOffFence } from "./AiOffFence";
import { ToggleRow } from "../sections/controls";
import { useProviderCatalog } from "../../ai/provider-catalog";
import { useSettings } from "../../../platform/prefs/SettingsContext";
import type { Strings } from "../../../platform/i18n/strings";
import { AI_NAME } from "../../../platform/i18n/names";
import { localizedLabel } from "../../ai/provider-connection";
import { writingProviderOf } from "../../../platform/prefs/settings-types";
import { ImageModelSection } from "../sections/image-model";
import { AgentModelSection, WritingModelSection } from "../sections/agent";
import { Select } from "../../../ui/controls/Select";
import { useTextusAi } from "../../ai/TextusAiSwitch";
import { Connect } from "../sections/connect";
import { ProvidersGroup } from "./ProvidersGroup";
import { orderProviders } from "../../ai/provider-order";
import { canGenerateImages } from "../../../platform/capabilities";

/**
 * Settings › Textus AI › Models: the master switch, then the model each use
 * takes - chat, writing help, images - on one row each: its provider and its
 * model together; then the providers, to sign in to one. A provider not
 * connected yet has a Connect… beside its row that selects it in the list
 * below. With Textus AI off the rest shows dimmed.
 */
export function ModelsPage(props: SettingsPageProps) {
  const { t, settings } = props;
  const ai = useTextusAi();
  return (
    <>
      <SettingsGroup>
        <ToggleRow
          label={AI_NAME}
          help={t.textusAiSwitchHelp}
          checked={ai.on}
          onChange={ai.set}
        />
      </SettingsGroup>
      <AiOffFence off={!settings.textusAi} t={t} note={false}>
        <ModelChoices t={t} />
        <ProvidersGroup {...props} />
      </AiOffFence>
    </>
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
