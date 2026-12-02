import { localize } from "../store/manifest";
import {
  pluginMayRun,
  pluginRecord,
  windowInfo,
  type PluginRecord,
} from "../store/plugin-records";
import { activate } from "./activation";
import {
  CONTRIBUTION_KINDS,
  type ContributionDeps,
} from "./contribution-kinds";

export type { ContributionDeps };

/**
 * What an on plugin adds to the window, registered from its manifest alone
 * (contribution-kinds.ts); its code starts the first time one is used, or
 * sooner if the manifest asks (activation.ts).
 */

const contributions = new Map<string, (() => void)[]>();

/** Adds an undo to what goes when the plugin is withdrawn. */
export function addContribution(id: string, undo: () => void): void {
  contributions.get(id)?.push(undo);
}

/** Registers what an on plugin adds. */
export function applyContributions(
  record: PluginRecord,
  deps: ContributionDeps,
) {
  const manifest = record.manifest;
  if (!manifest || contributions.has(record.id)) return;
  const id = record.id;
  const text = (value: string) =>
    localize(manifest, value, windowInfo().language());
  const titleOf = (command: string) =>
    text(
      manifest.contributes.commands.find((c) => c.command === command)?.title ??
        command,
    );
  const plugin = { id, record, manifest, text, titleOf, deps };
  const undo = CONTRIBUTION_KINDS.flatMap((kind) => kind(plugin));
  contributions.set(id, undo);
  const start = async () => {
    if (pluginMayRun(pluginRecord(id))) await deps.start(id).catch(() => {});
  };
  undo.push(...activate(id, manifest, start));
}

export function withdrawContributions(id: string) {
  for (const undo of contributions.get(id) ?? []) undo();
  contributions.delete(id);
}

/** Every plugin that added something. */
export function contributingPlugins(): string[] {
  return [...contributions.keys()];
}
