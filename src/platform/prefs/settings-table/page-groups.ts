import type { TextKey } from "../../i18n/strings";

/** A group of rows on a Settings page: its heading (a string of the UI's,
 *  or text that is the same in every language), whether it is the page's
 *  Advanced fold, or bare: rows that draw their own groups. */
export interface PageGroup {
  id: string;
  title?: TextKey;
  text?: string;
  fold?: true;
  bare?: true;
}

const ADVANCED: PageGroup = { id: "advanced", fold: true };

/** Each page's groups, in the order they are drawn. A group none of whose
 *  rows shows isn't drawn. */
export const PAGE_GROUPS: Record<string, readonly PageGroup[]> = {
  // The dozen most changed, each the very row its own page has.
  common: [
    { id: "look", title: "navAppearance" },
    { id: "edit", title: "navEditing" },
    { id: "files", title: "settingsFilesGroup" },
    { id: "updates", title: "settingsUpdatesGroup" },
  ],
  "look-basic": [
    { id: "interface", title: "navInterface" },
    { id: "text", title: "appearanceTextGroup" },
    { id: "window", title: "windowLayoutGroup" },
    ADVANCED,
  ],
  "look-themes": [{ id: "store", bare: true }],
  "edit-text": [
    { id: "typing", title: "settingsMdTypingGroup" },
    { id: "display", title: "settingsMdDisplayGroup" },
    { id: "tools", title: "settingsToolsGroup" },
    ADVANCED,
  ],
  shortcuts: [{ id: "keys", bare: true }],
  general: [
    { id: "open-close", title: "generalOpenCloseLabel" },
    { id: "files", title: "settingsFilesGroup" },
  ],
  "edit-img": [{ id: "images", title: "imageStorageGroupLabel" }],
  "edit-export": [
    { id: "pdf", text: "PDF" },
    { id: "pandoc", title: "settingsPandocGroup" },
    ADVANCED,
  ],
  models: [{ id: "switch" }, { id: "models", bare: true }],
  chat: [
    { id: "chat", title: "modelUseChat" },
    { id: "research", title: "researchGroup" },
    { id: "writing", title: "writingFeaturesLabel" },
  ],
  memory: [
    { id: "memory", title: "memoryGroup" },
    { id: "project", title: "projectGroup" },
  ],
  skills: [{ id: "skills", bare: true }],
  mcp: [{ id: "servers", bare: true }],
  extensions: [{ id: "all", bare: true }],
  system: [{ id: "system", title: "generalSystemLabel" }, ADVANCED],
  privacy: [
    { id: "chat-history", title: "privacyChatHistoryLabel" },
    { id: "data", title: "privacyDataLabel" },
  ],
  about: [
    { id: "card", bare: true },
    { id: "updates", title: "settingsUpdatesGroup" },
    { id: "help", title: "settingsHelpGroup" },
    { id: "links", bare: true },
  ],
};
