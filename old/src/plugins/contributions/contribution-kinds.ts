import type { PluginManifest } from "../store/manifest-types";
import type { PluginRecord } from "../store/plugin-records";
import { MENU_KINDS } from "./contribution-menus";
import { VIEW_KINDS } from "./contribution-views";

/**
 * Each kind of thing a manifest adds to the window, registered from the
 * manifest alone: a new kind is one more entry, in contribution-menus.ts
 * (commands and where they are offered) or contribution-views.ts (what is
 * drawn).
 */

export interface ContributionDeps {
  /** Runs one of the plugin's commands in its code, starting it first. */
  runPluginCommand(
    id: string,
    command: string,
    args: unknown[],
  ): Promise<unknown>;
  start(id: string): Promise<void>;
}

/** What a kind is given of the plugin it registers for. */
interface Contributing {
  id: string;
  record: PluginRecord;
  manifest: PluginManifest;
  /** A manifest string in the UI's language. */
  text(value: string): string;
  /** A command's title, in the UI's language. */
  titleOf(command: string): string;
  deps: ContributionDeps;
}

/** Registers one kind for a plugin; the undos. */
export type ContributionKind = (plugin: Contributing) => (() => void)[];

export const CONTRIBUTION_KINDS: readonly ContributionKind[] = [
  ...MENU_KINDS,
  ...VIEW_KINDS,
];
