import { hasTextusAi } from "../../../platform/capabilities";
import { fill } from "../../../platform/i18n/fill";
import type { Strings } from "../../../platform/i18n/strings";
import type { Permission } from "./manifest";

/** Each permission's words, but those naming a host, a plugin or a file. */
export const PERMISSION_LABELS: Record<
  Exclude<
    Permission,
    `network:${string}` | `commands:${string}` | `hidden:${string}`
  >,
  keyof Strings
> = {
  "editor.read": "pluginPermEditorRead",
  "editor.write": "pluginPermEditorWrite",
  "editor.propose": "pluginPermEditorPropose",
  "files.read": "pluginPermFilesRead",
  "files.write": "pluginPermFilesWrite",
  clipboard: "pluginPermClipboard",
  "editor.input": "pluginPermEditorInput",
  "project.data": "pluginPermProjectData",
  "ai.tools": "pluginPermAiTools",
  "ai.model": "pluginPermAiModel",
  comments: "pluginPermComments",
  notifications: "pluginPermNotifications",
  background: "pluginPermBackground",
  agents: "pluginPermAgents",
  appearance: "pluginPermAppearance",
  "git.commit": "pluginPermGitCommit",
  "git.sync": "pluginPermGitSync",
  ssh: "pluginPermSsh",
};

/** The permissions worth naming to the user: where Textus AI isn't offered,
 *  the AI's (granted all the same, they do nothing there). */
export function shownPermissions(
  permissions: readonly Permission[],
): Permission[] {
  return hasTextusAi
    ? [...permissions]
    : permissions.filter((p) => !p.startsWith("ai."));
}

/** A permission in plain words, as the install dialog and a plugin's page
 *  in Settings name it. */
export function permissionLabel(permission: Permission, t: Strings): string {
  const label = PERMISSION_LABELS[permission as keyof typeof PERMISSION_LABELS];
  if (label) return t[label] as string;
  if (permission.startsWith("hidden:"))
    return fill(t.pluginPermHidden, {
      path: permission.slice("hidden:".length),
    });
  if (permission.startsWith("commands:"))
    return fill(t.pluginPermCommands, {
      plugin: permission.slice("commands:".length),
    });
  const host = permission.slice("network:".length);
  return host === "*"
    ? t.pluginPermNetworkAny
    : fill(t.pluginPermNetwork, { host });
}

/** The HTTPS hosts a plugin was granted, for its webviews' frames. */
export function grantedHosts(granted: readonly Permission[]): string[] {
  return granted
    .filter((p) => p.startsWith("network:"))
    .map((p) => p.slice("network:".length))
    .filter((host) => !/^(localhost|127\.0\.0\.1)(:|$)/.test(host));
}
