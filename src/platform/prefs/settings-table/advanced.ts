import {
  canAutoUpdate,
  canDropFilesIntoTree,
  canInstallCliCommand,
  canSetDefaultEditor,
  canTrashFiles,
  canUseWindows,
  hasTextusAi,
  isDesktopApp,
} from "../../capabilities";
import { UPDATE_CHANNELS } from "../../update-channel";
import BACKEND_DEFAULTS from "../backend-defaults.json";
import { PROXY_TYPES } from "../settings-values";
import { custom, row, stored, toggle } from "./types";

const system = (group: string) => ({ page: "system", group });
const privacy = (group: string) => ({ page: "privacy", group });
const about = (group: string) => ({ page: "about", group });

/** Advanced: System (the system's integrations, then the proxy and the file
 *  tree's two confirmations folded away), Privacy & data, About. Then a
 *  phone's Extensions page, and what belongs to no page. */
export const ADVANCED = [
  // A desktop's own: the phone has no windows to close, no default editor
  // and no terminal.
  row({
    ...system("system"),
    custom: "defaultEditor",
    when: () => canSetDefaultEditor,
  }),
  custom("runInBackground", BACKEND_DEFAULTS.runInBackground, "background", {
    ...system("system"),
    when: () => canUseWindows,
  }),
  row({
    ...system("system"),
    custom: "cliCommand",
    when: () => canInstallCliCommand,
  }),
  // Rarely changed, and for those who know their network.
  custom("proxyType", "system", "proxy", system("advanced"), PROXY_TYPES),
  stored("proxyHost", ""),
  stored("proxyPort", ""),
  stored("proxyUsername", ""),
  stored("proxyPassword", ""),
  toggle("confirmTreeCopy", true, {
    ...system("advanced"),
    title: "confirmTreeCopyLabel",
    when: () => canDropFilesIntoTree,
  }),
  toggle("confirmTreeTrash", true, {
    ...system("advanced"),
    title: "confirmTreeTrashLabel",
    when: () => canTrashFiles,
  }),

  // A switch off only stops new writes; a clear can't be undone.
  toggle("enableChatHistory", true, {
    ...privacy("chat-history"),
    title: "privacyChatHistoryToggle",
    when: () => hasTextusAi,
  }),
  row({
    ...privacy("chat-history"),
    custom: "clearChatHistory",
    when: () => hasTextusAi,
  }),
  row({ ...privacy("data"), custom: "clearDrafts" }),
  row({
    ...privacy("data"),
    custom: "settingsFile",
    when: () => isDesktopApp,
  }),

  row({ ...about("card"), custom: "aboutCard" }),
  custom(
    "updateChannel",
    "stable",
    "updateChannel",
    { ...about("updates"), common: "updates", when: () => canAutoUpdate },
    UPDATE_CHANNELS,
  ),
  row({ ...about("help"), custom: "helpLinks" }),
  row({ ...about("links"), custom: "aboutLinks" }),

  // A phone's: there plugins, themes and skills are managed in Settings.
  custom("plugins", {}, "extensions", { page: "extensions", group: "all" }),
  stored("creations", []),
  stored("onboardingShown", false),
];
