import { pluginString } from "../host/plugin-string";
import type { PluginManifest } from "./manifest-types";

/**
 * A plugin's manifest, `textus-plugin.json`: read and checked in Rust
 * (src-tauri/crates/plugins/src/manifest) before any of the plugin runs or is
 * shown; the window gets it read (`InstalledPlugin.manifest`, the catalog's
 * entries, `plugins.readManifest`). User-facing strings may be `%key%`,
 * looked up in `l10n` here.
 */

type PlainPermission =
  | "editor.read"
  | "editor.write"
  | "editor.propose"
  | "editor.input"
  | "files.read"
  | "files.write"
  | "clipboard"
  | "project.data"
  | "ai.tools"
  | "ai.model"
  | "comments"
  | "notifications"
  | "background"
  | "agents"
  | "appearance"
  | "git.commit"
  | "git.sync"
  | "ssh";

/** A permission, as the manifest names it. `network:<host>` names one
 *  host (`*.domain` for its subdomains, `host:port`, or `*` for any);
 *  `commands:<plugin id>` lets it run that plugin's listed commands;
 *  `hidden:<path>` lets it read that hidden file of the open folder. */
export type Permission =
  | PlainPermission
  | `network:${string}`
  | `commands:${string}`
  | `hidden:${string}`;

/** `%key%` looked up for `lang` (pluginString's order); anything else as
 *  written. */
export function localize(
  manifest: Pick<PluginManifest, "l10n">,
  value: string,
  lang: string,
): string {
  const key = /^%([^%]+)%$/.exec(value)?.[1];
  return key ? pluginString(manifest.l10n, lang, key) : value;
}

/** Whether `fileName` matches a custom editor's pattern: `*` for any run
 *  of characters, case left aside. */
export function matchesFilename(pattern: string, fileName: string): boolean {
  const re = new RegExp(
    `^${pattern
      .toLowerCase()
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}$`,
  );
  return re.test(fileName.toLowerCase());
}
