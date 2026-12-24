import type { FormatBarSide } from "../../../platform/prefs/settings-values";
import { BUILTIN_CONTENT_THEMES } from "../../../platform/prefs/builtin-themes";
import {
  canAutoUpdate,
  canExportPdf,
  canOpenFolder,
  canToggleFullscreen,
  canUseWindows,
  hasDocumentsList,
  hasTextusAi,
  isDesktopApp,
  isMobileApp,
  isPlayground,
} from "../../../platform/capabilities";

/** Which view modes are on, for the check marks beside them. */
export interface MenuChecks {
  sidebar?: boolean;
  agentPanel?: boolean;
  formatBar?: boolean;
  /** Which edge the format bar is on, when shown. */
  formatBarSide?: FormatBarSide;
  /** Textus AI's master switch; unset counts as on. */
  textusAi?: boolean;
  sourceMode?: boolean;
  splitView?: boolean;
  typewriter?: boolean;
  zen?: boolean;
  /** The document on screen can't be changed. */
  readOnly?: boolean;
  /** The document on screen tracks the writer's changes (Edit). */
  trackChanges?: boolean;
  fullscreen?: boolean;
  /** The window shows its dark appearance, chosen or the system's. */
  dark?: boolean;
  /** The editor theme in force; unset, the default. */
  themeId?: string;
  /** Not a check mark: the installed themes, listed after the built-in. */
  userThemes?: readonly { id: string; name: string }[];
  /** Not a check mark: a folder is open, so Close Folder has something to
   *  close. */
  folderOpen?: boolean;
  /** Not a check mark: the tab in front is a page (AI, Settings), with no
   *  document to save, share or search. */
  noDocument?: boolean;
}

/** When a command is there, can run, and shows a check mark. */
interface CommandState {
  /** This platform leaves it out of its menu and its palette. */
  leftOut?: boolean;
  /** This platform can't do it at all: its key does nothing either. */
  cannot?: boolean;
  /** Off (greyed) unless something is open or on. */
  disabled?: (checks: MenuChecks) => boolean;
  /** Its check mark. */
  checked?: (checks: MenuChecks) => boolean;
}

/** View › Mode's four. */
export type ViewModeChoice = "default" | "source" | "split" | "read-only";

/** View › Mode's one check: read-only first, it is the document's. */
export const viewModeNow = (
  checks: Pick<MenuChecks, "readOnly" | "sourceMode" | "splitView">,
): ViewModeChoice =>
  checks.readOnly
    ? "read-only"
    : checks.sourceMode
      ? "source"
      : checks.splitView
        ? "split"
        : "default";

/** View › Format Bar's one check: hidden, or the edge it is on. */
const barOn = (checks: MenuChecks) =>
  checks.formatBar ? (checks.formatBarSide ?? "top") : "hidden";

/**
 * Every command's state, by its name in the command table (commands.json):
 * what a platform leaves out (on an iPad what it can't do - windows,
 * quitting, updating itself, Textus AI - and what About leaves to the
 * desktop), what stays off, and what is checked. The one place it is
 * written: the drawn menu, the native bar's check marks, the palette and
 * the keys all ask here.
 */
const COMMAND_STATE: Record<string, CommandState> = {
  "toggle-sidebar": { checked: (checks) => !!checks.sidebar },
  "toggle-agent-panel": {
    leftOut: !hasTextusAi,
    disabled: (checks) => checks.textusAi === false,
    checked: (checks) => !!checks.agentPanel,
  },
  "format-bar-top": { checked: (checks) => barOn(checks) === "top" },
  "format-bar-left": { checked: (checks) => barOn(checks) === "left" },
  "format-bar-right": { checked: (checks) => barOn(checks) === "right" },
  "format-bar-hidden": { checked: (checks) => barOn(checks) === "hidden" },
  "view-mode-default": {
    checked: (checks) => viewModeNow(checks) === "default",
  },
  "toggle-source-mode": {
    checked: (checks) => viewModeNow(checks) === "source",
  },
  "toggle-split-view": { checked: (checks) => viewModeNow(checks) === "split" },
  "toggle-typewriter-mode": { checked: (checks) => !!checks.typewriter },
  "toggle-zen-mode": { checked: (checks) => !!checks.zen },
  "toggle-read-only": {
    checked: (checks) => viewModeNow(checks) === "read-only",
  },
  "toggle-appearance": { checked: (checks) => !!checks.dark },
  "track-changes": { checked: (checks) => !!checks.trackChanges },
  "help-doc:agent": { leftOut: !hasTextusAi },
  "help-doc:welcome": { leftOut: !isDesktopApp },
  "help-report": { leftOut: !isDesktopApp },
  "new-window": { leftOut: !canUseWindows },
  "close-window": { leftOut: !canUseWindows },
  quit: { leftOut: !canUseWindows },
  "check-updates": { leftOut: !canAutoUpdate },
  "export-pdf": { leftOut: !canExportPdf },
  fullscreen: { leftOut: !canToggleFullscreen },
  // The playground's one folder is always open: closing it left nothing to
  // open.
  "close-folder": {
    leftOut: isPlayground,
    disabled: (checks) => !checks.folderOpen,
  },
  "search-files": { cannot: !canOpenFolder },
  // A phone's own, where a desktop shows the document in its folder.
  share: { leftOut: !isMobileApp, disabled: (checks) => !!checks.noDocument },
  documents: { leftOut: !hasDocumentsList },
};

/** Whether the command `id` is left out of this platform's menu. */
export const leftOutOfMenu = (id: string): boolean =>
  !!COMMAND_STATE[id]?.leftOut;

/** Whether this platform can run the command `id` at all. */
export const canRunHere = (id: string): boolean => !COMMAND_STATE[id]?.cannot;

/** `{ disabled }` for a command that can be off, as it is now; else
 *  nothing. */
export function disabledNow(
  id: string,
  checks: MenuChecks,
): { disabled?: boolean } {
  const disabled = COMMAND_STATE[id]?.disabled;
  return disabled ? { disabled: disabled(checks) } : {};
}

/**
 * The check marks keyed by native menu id, for the macOS check items. Full
 * Screen is left out: AppKit marks its own.
 */
export function nativeMenuChecks(checks: MenuChecks): Record<string, boolean> {
  const { themeId = "default", userThemes = [] } = checks;
  return Object.fromEntries([
    ...Object.entries(COMMAND_STATE).flatMap(([id, state]) =>
      state.checked ? [[id, state.checked(checks)] as const] : [],
    ),
    ...[...BUILTIN_CONTENT_THEMES, ...userThemes].map(
      ({ id }) => [`theme:${id}`, id === themeId] as const,
    ),
  ]);
}
