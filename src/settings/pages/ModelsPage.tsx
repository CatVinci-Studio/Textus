import type { SettingsPageProps } from "./types";
import { SettingsGroup } from "./SettingsGroup";
import { AiOffFence } from "./AiOffFence";
import { ToggleRow } from "../sections/controls";
import { useProviderCatalog } from "../../ai/provider-catalog";
import { useSettings } from "../../prefs/SettingsContext";
import type { Strings } from "../../i18n/strings";
import { AI_NAME } from "../../i18n/names";
import { localizedLabel } from "../../ai/provider-connection";
import { writingProviderOf } from "../../prefs/settings-types";
import { ImageModelSection } from "../sections/image-model";
import { AgentModelSection, WritingModelSection } from "../sections/agent";
import { Select } from "../../engine/controls/Select";
import { useTextusAi } from "../../ai/TextusAiSwitch";
import { Connect } from "../sections/connect";

/**
 * Settings › Textus AI › Models: the master switch, then the model each use
 * takes - chat, writing help, images - on one row each: its provider and its
 * model together. A provider not connected yet has a Connect… beside it that
 * opens Providers at it. With Textus AI off the rows show dimmed.
 */
export function ModelsPage({ t, settings }: SettingsPageProps) {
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
      <ImageModelSection t={t} />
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
      {catalog.map((entry) => (
        <option key={entry.id} value={entry.id}>
          {localizedLabel(entry, t)}
        </option>
      ))}
    </Select>
  );
}
