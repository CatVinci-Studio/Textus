// Which tab Settings › Extensions opens on, kept apart from the page so
// what links there needn't load it.

import { hasTextusAi } from "../../../platform/capabilities";

/** Extensions is a phone's page (the sidebar's panels are the others'), where
 *  themes and skills have pages of their own in the list: it holds the plugins
 *  and, where there is Textus AI, Create. */
export type ExtensionsTab = "plugins" | "create";

/** What decides which tabs show. */
interface ExtensionsPlace {
  /** Textus AI is offered (not on iOS). */
  ai: boolean;
}

/** The page's tabs, in order, each where it shows. */
const TABS: [ExtensionsTab, (p: ExtensionsPlace) => boolean][] = [
  ["plugins", () => true],
  ["create", (p) => p.ai],
];

export function extensionsTabs(
  place: ExtensionsPlace = { ai: hasTextusAi },
): ExtensionsTab[] {
  return TABS.filter(([, shows]) => shows(place)).map(([id]) => id);
}

/** The tab Extensions opens on: the last one shown, or the one another page
 *  sent the user to; else the first the layout shows when it opens. */
let lastTab: ExtensionsTab | null = null;

/** Makes the next Extensions page open on `tab` (Create from the AI panel). */
export function openExtensionsTab(tab: ExtensionsTab): void {
  lastTab = tab;
}

/** The plugin whose page Plugins opens on next, once. */
let startPlugin: string | null = null;

/** Makes the next Extensions page open on plugin `id`'s page (its settings
 *  are there), from the Plugins menu. */
export function openPluginPage(id: string): void {
  lastTab = "plugins";
  startPlugin = id;
}

export function takeStartPlugin(): string | null {
  const id = startPlugin;
  startPlugin = null;
  return id;
}

export function extensionsStartTab(): ExtensionsTab {
  const tabs = extensionsTabs();
  return lastTab && tabs.includes(lastTab) ? lastTab : tabs[0];
}
