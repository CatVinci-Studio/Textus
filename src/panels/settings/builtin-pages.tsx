import type { ComponentType } from "react";
import { AboutPage } from "./pages/AboutPage";
import { AppearancePage, ThemeStorePage } from "./pages/AppearancePage";
import { ChatWritingPage } from "./pages/ChatWritingPage";
import {
  EditExportPage,
  EditImagesPage,
  EditTextPage,
} from "./pages/EditorPage";
import { ExtensionsPage } from "./pages/ExtensionsPage";
import { CommonPage } from "./pages/CommonPage";
import { GeneralPage } from "./pages/GeneralPage";
import { SystemPage } from "./pages/SystemPage";
import { ModelsPage } from "./pages/ModelsPage";
import { AiOffFence } from "./pages/AiOffFence";
import { MemoryPage } from "./pages/MemoryPage";
import { SkillsPage } from "./pages/SkillsPage";
import { McpPage } from "./pages/McpPage";
import { ShortcutsPage } from "./pages/ShortcutsPage";
import { PrivacySection } from "./sections/privacy";
import { settingsPages, type SettingsPageDef } from "./settings-pages";
import { SettingsIndexing } from "./indexing";
import type { SearchablePage } from "./SettingsSearch";
import type { SettingsPageProps } from "./pages/types";

/** The built-in Settings pages' components, by page id: loaded with
 *  Settings (its tab, its sheet, its list's search), never at startup. */
const BUILT_IN: Record<string, ComponentType<SettingsPageProps>> = {
  common: CommonPage,
  general: GeneralPage,
  system: SystemPage,
  "look-basic": AppearancePage,
  // The theme store: installed, available, import and export.
  "look-themes": ThemeStorePage,
  "edit-text": EditTextPage,
  "edit-img": EditImagesPage,
  "edit-export": EditExportPage,
  models: ModelsPage,
  chat: ChatWritingPage,
  memory: MemoryPage,
  skills: SkillsPage,
  mcp: McpPage,
  extensions: ExtensionsPage,
  shortcuts: ShortcutsPage,
  privacy: ({ t }) => <PrivacySection t={t} />,
  about: AboutPage,
};

/** Each Textus AI page, drawn dimmed and inert while Textus AI is off: its
 *  rows stay readable and searchable. */
const NEEDS_AI = new Map<
  ComponentType<SettingsPageProps>,
  ComponentType<SettingsPageProps>
>();

function needsAi(
  Page: ComponentType<SettingsPageProps>,
): ComponentType<SettingsPageProps> {
  let Guarded = NEEDS_AI.get(Page);
  if (!Guarded) {
    Guarded = function NeedsAi(props: SettingsPageProps) {
      return (
        <AiOffFence off={!props.settings.textusAi} t={props.t}>
          <Page
            {...props}
            indexing={props.indexing || !props.settings.textusAi}
          />
        </AiOffFence>
      );
    };
    NEEDS_AI.set(Page, Guarded);
  }
  return Guarded;
}

/** What draws `page`: a plugin's own component, or the built-in one. */
export function pageComponent(
  page: SettingsPageDef,
): ComponentType<SettingsPageProps> {
  const Page = page.Page ?? BUILT_IN[page.id] ?? (() => null);
  // Models fences itself: its own switch must stay in reach while off.
  return page.group === "ai" && page.id !== "models" ? needsAi(Page) : Page;
}

/** Every page drawn for the search's index, out of sight and never used,
 *  with the caller's props: the sheet's say `phone`, which decides the
 *  rows a page has. `name` heads a page's results where they are grouped. */
export function searchablePages(
  name: (page: SettingsPageDef) => string,
  props: (page: SettingsPageDef) => SettingsPageProps,
): SearchablePage[] {
  // Common repeats rows of the other pages: a row is found where it lives.
  const pages = settingsPages().filter((page) => page.id !== "common");
  return pages.map((page) => {
    const Page = pageComponent(page);
    return {
      key: page.id,
      name: name(page),
      render: () => (
        <SettingsIndexing.Provider value>
          <Page {...props(page)} indexing />
        </SettingsIndexing.Provider>
      ),
    };
  });
}
