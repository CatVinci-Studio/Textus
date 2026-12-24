import { fill } from "../../../platform/i18n/fill";
import type { Strings } from "../../../platform/i18n/strings";
import { PANDOC_FORMATS } from "../export-formats";
import { pluginFormats } from "../plugin-export-formats";
import {
  canExportWithPandoc,
  isDesktopApp,
} from "../../../platform/capabilities";
import type {
  HeadingAction,
  Shortcuts,
} from "../../../platform/prefs/SettingsContext";
import { basename } from "../../../platform/utils/path";

import { themeChoices } from "../../../platform/prefs/builtin-themes";
import type { MenuNode, RecentLists } from "./app-menu-model";
import { nativeMenuChecks, type MenuChecks } from "./command-state";
import { pluginMenuNodes, type PluginMenuEntry } from "./plugin-menu";

/** Parts of the menus built from what is open now: File › Open Recent and
 *  Export, Format's entries, the Plugins menu. */

/** Recent files by name, full path on hover. A folder's name ends in a
 *  separator to tell it from the files. */
export function recentEntries(t: Strings, recents: RecentLists): MenuNode[] {
  const { files, folders } = recents;
  if (files.length === 0 && folders.length === 0) {
    return [{ label: t.menuRecentNone, disabled: true }];
  }
  const folderNodes = folders.map((path): MenuNode => {
    const trimmed = path.replace(/[\\/]+$/, "");
    const sep = trimmed.includes("\\") && !trimmed.includes("/") ? "\\" : "/";
    return {
      label: `${basename(trimmed) || trimmed}${sep}`,
      title: path,
      action: { native: `recent-folder:${path}` },
    };
  });
  const fileNodes = files.map((path): MenuNode => ({
    label: basename(path) || path,
    title: path,
    action: { native: `recent:${path}` },
  }));
  return [
    ...folderNodes,
    ...(folderNodes.length && fileNodes.length ? ["separator" as const] : []),
    ...fileNodes,
    "separator",
    { label: t.menuRecentClear, action: { native: "recent-clear" } },
  ];
}

/** File › Export's pandoc formats (export-formats.json), then the formats
 *  plugins add (desktop). */
export function pandocEntries(t: Strings): MenuNode[] {
  if (!canExportWithPandoc) return [];
  return [
    ...PANDOC_FORMATS.map((f) => ({
      label: t[f.key],
      action: { native: `export-pandoc:${f.format}` } as const,
    })),
    // Desktop only: a phone or iPad saves through the Files app, which
    // takes text alone.
    ...(isDesktopApp ? pluginFormats() : []).map((f) => ({
      label: f.label,
      action: { native: `plugin-export:${f.key}` } as const,
    })),
  ];
}

/** View › Editor theme: the built-in themes and the installed, the one in
 *  force ticked. */
export function themeEntries(t: Strings, checks: MenuChecks): MenuNode[] {
  const checked = nativeMenuChecks(checks);
  return themeChoices(t, checks.userThemes ?? []).map(({ id, name }) => ({
    label: name,
    action: { native: `theme:${id}` } as const,
    checked: !!checked[`theme:${id}`],
  }));
}

/** Format's heading levels, each with the key Settings gives it. */
export function headingEntries(t: Strings, shortcuts: Shortcuts): MenuNode[] {
  return [1, 2, 3, 4, 5, 6].map((level) => ({
    label: fill(t.menuHeadingTemplate, { n: String(level) }),
    accel: shortcuts[`setHeading${level}` as HeadingAction] || undefined,
    action: { native: `insert-block:h${level}` },
  }));
}

/** The Plugins menu's entries: plugin commands, then Manage Plugins…. */
export function pluginEntries(
  t: Strings,
  plugins: readonly PluginMenuEntry[],
): MenuNode[] {
  return [
    ...(plugins.length
      ? pluginMenuNodes(plugins)
      : [{ label: t.menuNoPluginCommands, disabled: true }]),
    "separator",
    { label: t.menuManagePlugins, action: { native: "manage-plugins" } },
  ];
}

/** The Plugins menu, for the phone's flat list. */
export function pluginsMenu(
  t: Strings,
  plugins: readonly PluginMenuEntry[],
): MenuNode[] {
  return [{ label: t.menuPlugins, submenu: pluginEntries(t, plugins) }];
}
