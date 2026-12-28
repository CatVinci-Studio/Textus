import type { TabDisk } from "./tab-disk";
import { useEffect, useRef } from "react";
import { createSubscribers } from "../../platform/utils/store";
import { pageRemadeInPlace } from "../../platform/capabilities";
import { drafts } from "../../platform/ipc";
import { tabIsDirty, type DocTab, type HelpDoc } from "./doc-tabs";
import type { TabView } from "./tab-view";
import { writeTabOrder } from "./tab-order";
import { BATCH_WRITE_MS } from "../../platform/utils/timing";

/**
 * What a window has open, kept in its sessionStorage: a reload of the page
 * (an error screen's Reload, a refresh while developing) comes back to the
 * same tabs, unsaved text included. Launch-time restore hands its documents
 * out once per run, so without this a reloaded window opened empty. A new
 * window starts with an empty sessionStorage, and so with none of this.
 */

const KEY = "textus-reload-tabs";

/** One tab as kept: a saved document by its path alone, read again from
 *  disk; one with unsaved text, or none of its own, with its text; a
 *  plugin's view by what it shows. */
export interface KeptTab {
  /** The tab's id before the reload, whose draft is then let go. */
  id?: string;
  path: string | null;
  view?: TabView;
  helpDoc?: HelpDoc;
  draftTitle?: string;
  sourceMode?: boolean;
  /** `disk` is missing in what a build before versions kept. */
  text?: { content: string; savedContent: string; disk?: TabDisk | null };
}

interface KeptTabs {
  tabs: KeptTab[];
  active: number;
}

/** The window's tabs; `withText` false keeps paths only (draft recovery
 *  switched off). */
export function keptTabs(
  tabs: DocTab[],
  activeTabId: string,
  withText: boolean,
): KeptTabs {
  const kept = tabs.map((tab): KeptTab => {
    if (tab.view) return { id: tab.id, path: tab.path, view: tab.view };
    const needsText = !tab.path || tabIsDirty(tab);
    return {
      id: tab.id,
      path: tab.path,
      ...(tab.helpDoc && { helpDoc: tab.helpDoc }),
      ...(tab.draftTitle && { draftTitle: tab.draftTitle }),
      ...(tab.sourceMode && { sourceMode: true }),
      ...(withText &&
        needsText &&
        !tab.helpDoc && {
          text: {
            content: tab.content,
            savedContent: tab.savedContent,
            disk: tab.disk,
          },
        }),
    };
  });
  return {
    tabs: kept,
    active: Math.max(
      0,
      tabs.findIndex((tab) => tab.id === activeTabId),
    ),
  };
}

/** Where the page may be made anew without a reload, the app's process
 *  keeps the tabs instead, asked through its own commands. */
const processKeeps = () => pageRemadeInPlace;

function session(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Writes the tabs down; past the storage's quota, without their text,
 *  so at least the documents come back. */
export function writeKeptTabs(kept: KeptTabs): void {
  writeKept(kept);
  writeTabOrder(kept.tabs, kept.active);
}

/** Each tab's text as written down last, by tab: the next write leaves
 *  what is unchanged, so a pause in typing writes the document typed in,
 *  not every unsaved document's whole text again. */
const textsWritten = new Map<string, KeptTab["text"]>();
const textKey = (id: string) => `${KEY}:text:${id}`;

const sameText = (a: KeptTab["text"], b: KeptTab["text"]) =>
  !!a &&
  !!b &&
  a.content === b.content &&
  a.savedContent === b.savedContent &&
  a.disk?.version === b.disk?.version;

function writeKept(kept: KeptTabs): void {
  if (processKeeps()) {
    void drafts.keepPageTabs(JSON.stringify(kept)).catch(() => {});
    return;
  }
  const storage = session();
  if (!storage) return;
  try {
    // The list without the texts; each text under its tab's own key, the
    // tab marked as having one.
    const listed = kept.tabs.map(({ text, ...tab }) =>
      text && tab.id ? { ...tab, textKept: true } : tab,
    );
    const withText = new Set<string>();
    for (const tab of kept.tabs) {
      if (!tab.text || !tab.id) continue;
      withText.add(tab.id);
      if (sameText(textsWritten.get(tab.id), tab.text)) continue;
      storage.setItem(textKey(tab.id), JSON.stringify(tab.text));
      textsWritten.set(tab.id, tab.text);
    }
    forgetTextsBut(storage, withText);
    storage.setItem(KEY, JSON.stringify({ ...kept, tabs: listed }));
  } catch {
    forgetTextsBut(storage, new Set());
    try {
      // Without their ids too, so their drafts stay for the next launch.
      const paths = kept.tabs.map((tab) => ({
        ...tab,
        id: undefined,
        text: undefined,
      }));
      storage.setItem(KEY, JSON.stringify({ ...kept, tabs: paths }));
    } catch {
      storage.removeItem(KEY);
    }
  }
}

/** The texts of tabs other than `keep` let go. */
function forgetTextsBut(storage: Storage, keep: ReadonlySet<string>) {
  const prefix = textKey("");
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (!key?.startsWith(prefix)) continue;
    const id = key.slice(prefix.length);
    if (keep.has(id)) continue;
    storage.removeItem(key);
    textsWritten.delete(id);
  }
}

/** The tabs this page had before it was reloaded, or null for a new one. */
export async function readKeptTabs(): Promise<KeptTabs | null> {
  try {
    const raw = processKeeps()
      ? await drafts.keptPageTabs()
      : session()?.getItem(KEY);
    if (!raw) return null;
    const kept = JSON.parse(raw) as KeptTabs;
    if (!Array.isArray(kept.tabs) || kept.tabs.length === 0) return null;
    return { ...kept, tabs: kept.tabs.map(withItsText) };
  } catch {
    return null;
  }
}

/** A listed tab with the text kept under its own key put back. */
function withItsText(listed: KeptTab & { textKept?: boolean }): KeptTab {
  const { textKept, ...tab } = listed;
  if (!textKept || !tab.id) return tab;
  const raw = session()?.getItem(textKey(tab.id));
  return raw ? { ...tab, text: JSON.parse(raw) as KeptTab["text"] } : tab;
}

// Until the launch-time restore has put the kept tabs back, the window's
// tabs are its blank start, not something to write over them.
let restored = false;
const whenRestored = new Set<() => void>();
const restoredNow = createSubscribers();

/** The launch's restore is done: the window's documents and islands are
 *  back (startup-restore.ts). */
export function keptTabsRestored(): void {
  restored = true;
  for (const done of whenRestored) done();
  whenRestored.clear();
  restoredNow.publish();
}

/** Whether the launch's restore is done, kept current in a component. */
export const startupRestored = (): boolean => restored;
export const subscribeStartupRestored = restoredNow.subscribe;

/** Calls `done` once the launch-time restore has opened everything it
 *  opens (at once if it has); returns the cancel. */
export function afterStartupRestore(done: () => void): () => void {
  if (restored) {
    done();
    return () => {};
  }
  whenRestored.add(done);
  return () => whenRestored.delete(done);
}

/** Keeps this window's tabs written down while it runs: once they rest, as
 *  the editors reported them (reading them live would write a large block's
 *  Markdown in the middle of typing, and its report comes back here anyway);
 *  and as the page goes away, with what isn't reported yet (`liveTabs`). */
export function useKeepTabs(
  tabs: DocTab[],
  activeTabId: string,
  withText: boolean,
  liveTabs: () => DocTab[],
): void {
  const latest = useRef({ activeTabId, withText, liveTabs });
  latest.current = { activeTabId, withText, liveTabs };

  useEffect(() => {
    if (!restored) return;
    const timer = setTimeout(
      () => writeKeptTabs(keptTabs(tabs, activeTabId, withText)),
      BATCH_WRITE_MS,
    );
    return () => clearTimeout(timer);
  }, [tabs, activeTabId, withText]);

  // Written once the restore is done, too: a page reloaded before any tab
  // changed would otherwise find nothing kept.
  useEffect(
    () =>
      afterStartupRestore(() => {
        const now = latest.current;
        writeKeptTabs(keptTabs(now.liveTabs(), now.activeTabId, now.withText));
      }),
    [],
  );

  useEffect(() => {
    const write = () => {
      if (!restored) return;
      const now = latest.current;
      writeKeptTabs(keptTabs(now.liveTabs(), now.activeTabId, now.withText));
    };
    window.addEventListener("pagehide", write);
    return () => window.removeEventListener("pagehide", write);
  }, []);
}
