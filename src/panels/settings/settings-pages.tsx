import type { ComponentType } from "react";
import type { Strings } from "../../platform/i18n/strings";
import {
  canExportPdf,
  canExportWithPandoc,
  canRunExternalAgents,
  hasTextusAi,
  isMobileApp,
} from "../../platform/capabilities";
import { lucide } from "../../ui/controls/icons";
import {
  Folder,
  Palette,
  PenLine,
  Puzzle,
  SlidersHorizontal,
  Sparkles,
  Star,
} from "lucide-react";
import type { SettingsPageProps } from "./pages/types";
import { isPhoneLayout } from "../../platform/phone-layout";

const NAV_ICON = 15;

/** A Settings page: its id, its name in the list, its icon (a page of its
 *  own's), the group it is listed under (Appearance's, Editing's, Files',
 *  Textus AI's, Advanced's), whether this platform shows it, and its component. Plugins add
 *  theirs the same way. */
export interface SettingsPageDef {
  id: string;
  label: (t: Strings) => string;
  Icon?: ComponentType<{ className?: string }>;
  group?: SettingsGroupId;
  /** Left out where it means nothing (Shortcuts on a phone). */
  available?: () => boolean;
  /** A plugin's page; the built-in ones' are builtin-pages.tsx's, loaded
   *  with Settings, not at startup. */
  Page?: ComponentType<SettingsPageProps>;
}

export type SettingsGroupId = "look" | "edit" | "files" | "ai" | "advanced";

/** The groups pages are listed under: a name and an icon, folded until
 *  opened. */
export const SETTINGS_GROUPS: Record<
  SettingsGroupId,
  { label: (t: Strings) => string; Icon: ComponentType<{ className?: string }> }
> = {
  look: { label: (t) => t.navAppearance, Icon: lucide(Palette, NAV_ICON) },
  edit: { label: (t) => t.navEditing, Icon: lucide(PenLine, NAV_ICON) },
  files: { label: (t) => t.settingsFilesGroup, Icon: lucide(Folder, NAV_ICON) },
  ai: { label: (t) => t.navAi, Icon: lucide(Sparkles, NAV_ICON) },
  advanced: {
    label: (t) => t.navAdvanced,
    Icon: lucide(SlidersHorizontal, NAV_ICON),
  },
};

const ai = () => hasTextusAi;

const BUILT_IN: SettingsPageDef[] = [
  // The dozen most changed, each row its own page's too.
  {
    id: "common",
    label: (t) => t.navCommon,
    Icon: lucide(Star, NAV_ICON),
  },
  {
    id: "look-basic",
    group: "look",
    label: (t) => t.navInterfaceText,
  },
  {
    id: "look-themes",
    group: "look",
    label: (t) => t.extensionsTabThemes,
  },
  {
    id: "edit-text",
    group: "edit",
    label: (t) => t.navEditText,
  },
  {
    id: "shortcuts",
    group: "edit",
    label: (t) => t.navShortcuts,
    // A phone has no keyboard to bind shortcuts on; a tablet may.
    available: () => !isPhoneLayout(),
  },
  {
    id: "general",
    group: "files",
    label: (t) => t.navGeneral,
  },
  {
    id: "edit-img",
    group: "files",
    label: (t) => t.navEditImages,
  },
  {
    id: "edit-export",
    group: "files",
    // Its PDF and Pandoc exports are the desktop's.
    available: () => canExportPdf || canExportWithPandoc,
    label: (t) => t.menuExport,
  },
  {
    id: "models",
    group: "ai",
    available: ai,
    label: (t) => t.navProvidersModels,
  },
  {
    id: "chat",
    group: "ai",
    available: ai,
    label: (t) => t.navChatWriting,
  },
  {
    id: "memory",
    group: "ai",
    available: ai,
    label: (t) => t.navMemoryProjects,
  },
  {
    id: "skills",
    group: "ai",
    available: ai,
    label: (t) => t.navSkills,
  },
  // MCP servers and external agents run on the desktop only.
  {
    id: "mcp",
    group: "ai",
    available: () => hasTextusAi && !isMobileApp && canRunExternalAgents,
    label: (t) => t.navExternalTools,
  },
  // A phone's: there plugins, themes and skills are managed in Settings;
  // the desktop and a tablet have the sidebar's plugins and these pages.
  {
    id: "extensions",
    label: (t) => t.navExtensions,
    Icon: lucide(Puzzle, NAV_ICON),
    available: () => isPhoneLayout(),
  },
  {
    id: "system",
    group: "advanced",
    label: (t) => t.generalSystemLabel,
  },
  {
    id: "privacy",
    group: "advanced",
    label: (t) => t.navPrivacyData,
  },
  {
    id: "about",
    group: "advanced",
    label: (t) => t.navAbout,
  },
];

const added: SettingsPageDef[] = [];

/** Adds a page after the built-in ones; the returned function takes it
 *  away again. An id already taken is refused. */
export function registerSettingsPage(page: SettingsPageDef): () => void {
  if (settingsPages().some((p) => p.id === page.id))
    throw new Error(`A Settings page "${page.id}" is already registered.`);
  added.push(page);
  return () => {
    const at = added.indexOf(page);
    if (at >= 0) added.splice(at, 1);
  };
}

export function settingsPages(): SettingsPageDef[] {
  return [...BUILT_IN, ...added].filter((p) => p.available?.() ?? true);
}

/** Where a page is, as a result in the search names it: its group, then
 *  its own name ("Appearance › Interface and text"). */
export function pageTrail(page: SettingsPageDef, t: Strings): string {
  const group = page.group && SETTINGS_GROUPS[page.group].label(t);
  return group ? `${group} › ${page.label(t)}` : page.label(t);
}

export function settingsPage(id: string): SettingsPageDef | undefined {
  return settingsPages().find((p) => p.id === id);
}

/** Pages in runs, as a phone lists them: a group's pages together under
 *  its name, and the pages around them in runs of their own. */
export interface SettingsSection {
  group?: SettingsGroupId;
  pages: SettingsPageDef[];
}

export function settingsSections(pages: SettingsPageDef[]): SettingsSection[] {
  const sections: SettingsSection[] = [];
  for (const page of pages) {
    const last = sections[sections.length - 1];
    if (last && last.group === page.group) last.pages.push(page);
    else sections.push({ group: page.group, pages: [page] });
  }
  return sections;
}
