import type { ComponentType } from "react";
import type { Settings } from "../../../platform/prefs/SettingsContext";
import { ExtensionsPage } from "../pages/ExtensionsPage";
import type { SettingsPageProps } from "../pages/types";
import { AboutCard, AboutLinks, HelpLinks } from "./about-rows";
import { AcpAgentsSection } from "./acp-agents";
import {
  AgentSystemPromptSection,
  AgentWorkspaceRootSection,
  AgentWorkspaceSection,
} from "./agent";
import { BackgroundSection } from "./background";
import {
  CompletionSourceRow,
  RevisionDisplayRow,
  SearchServiceRow,
} from "./chat-rows";
import { ExportFileRow, type FileSetting } from "./export-files";
import {
  CliCommandSection,
  DefaultEditorSection,
  UpdateChannelRow,
} from "./general";
import { ImageFolderRow, ImageHostTokenRow } from "./images";
import { InterfaceTextFold } from "./interface-text";
import { ClassicLookRow, FileIconThemeRow } from "./look-rows";
import { McpSection } from "./mcp";
import { ModelsRows, TextusAiRow } from "./models";
import { PandocArgsRows } from "./pandoc-args";
import { ClearChatHistoryRow, ClearDraftsRow } from "./privacy";
import { ProxySection } from "./proxy";
import { SettingsFileSection } from "./settings-file";
import { ShortcutsPage } from "./shortcuts-page";
import { WritingConventionsRow } from "./skills";
import { SkillsRows } from "./skills-page";
import { DocTextFold } from "./text-font";
import { ThemeSection, ThemesTab } from "./theme";

/** What a registered row is given: the page's props, and the key of the
 *  table's line that names it (one component may draw several keys). */
export type CustomRowProps = SettingsPageProps & { setting?: keyof Settings };

/**
 * The rows the settings table names instead of describing: each more than
 * a switch or a list (a picker with previews, a status from the system, a
 * list the user edits, a whole page of them). The table says where one
 * goes and when; this says what draws it.
 */
export const CUSTOM_ROWS: Record<string, ComponentType<CustomRowProps>> = {
  theme: ThemeSection,
  interfaceText: InterfaceTextFold,
  fileIconTheme: FileIconThemeRow,
  docText: DocTextFold,
  classicLook: ClassicLookRow,
  themeStore: ThemesTab,
  shortcuts: ShortcutsPage,
  imageFolder: ImageFolderRow,
  imageHostToken: ImageHostTokenRow,
  exportFile: ({ t, setting }) => (
    <ExportFileRow t={t} setting={setting as FileSetting} />
  ),
  pandocArgs: PandocArgsRows,
  textusAi: TextusAiRow,
  models: ModelsRows,
  revisionDisplay: RevisionDisplayRow,
  searchService: SearchServiceRow,
  completionSource: CompletionSourceRow,
  writingConventions: WritingConventionsRow,
  agentWorkspaceRoot: AgentWorkspaceRootSection,
  agentSystemPrompt: AgentSystemPromptSection,
  agentWorkspace: AgentWorkspaceSection,
  skills: SkillsRows,
  mcp: ({ t }) => <McpSection t={t} after={<AcpAgentsSection t={t} />} />,
  defaultEditor: DefaultEditorSection,
  background: BackgroundSection,
  cliCommand: CliCommandSection,
  proxy: ProxySection,
  clearChatHistory: ClearChatHistoryRow,
  clearDrafts: ClearDraftsRow,
  settingsFile: SettingsFileSection,
  aboutCard: AboutCard,
  updateChannel: UpdateChannelRow,
  helpLinks: HelpLinks,
  aboutLinks: AboutLinks,
  extensions: ExtensionsPage,
};
