import { useEffect, useRef } from "react";
import type { CaretPlace } from "../tab-editor";
import { readTabCaret, setTabCaretSink } from "../tab-editor";
import { onFlush } from "../../platform/storage/pending-writes";
import {
  getUiState,
  updateUiState,
  type UiState,
} from "../../platform/storage/ui-state";
import type { DocTab } from "./doc-tabs";
import { tabInUse } from "../../ui/layout/store";
import { BATCH_WRITE_MS } from "../../platform/utils/timing";

/**
 * Where each recently left document was: its caret and the place it was
 * being read at (a block and how far into it, as scrollTop moves with the
 * window's width), keyed by path with the file's version - a file changed
 * since opens at its top. Off when session restore is off.
 */

type Stored = UiState["lastCarets"];
type Entry = Stored[string];
/** A place a document was being read at. */
export type ScrollPlace = { block: number; into: number };

/** How `pos` counts: 2 since bold, code and formulas hold their
 *  delimiters as text (1.5.0). An entry without it is from before. */
const POSITIONS = 2;

/** The documents remembered; the least recently left go first. */
const LIMIT = 100;

/** Left in this window, newest last; `unwritten` are still to be sent. */
const local = new Map<string, Entry>();
const unwritten = new Set<string>();
let writeTimer: ReturnType<typeof setTimeout> | null = null;
/** Session restore is on: places are kept (useLastPlaces). */
let keeping = false;

const whole = (n: unknown) =>
  typeof n === "number" && Number.isInteger(n) && n >= 0;

function isEntry(value: unknown): value is Entry {
  if (typeof value !== "object" || value === null) return false;
  const { version, offset, pos, scroll } = value as Record<string, unknown>;
  const read = scroll as Record<string, unknown> | undefined;
  return (
    typeof version === "string" &&
    (whole(offset) ||
      whole(pos) ||
      (!!read && whole(read.block) && typeof read.into === "number"))
  );
}

/** A stored map, untrusted: what is valid. */
function validEntries(stored: unknown): Map<string, Entry> {
  const entries = new Map<string, Entry>();
  if (typeof stored !== "object" || stored === null) return entries;
  for (const [path, entry] of Object.entries(stored))
    if (isEntry(entry)) entries.set(path, entry);
  return entries;
}

/** `stored` with this window's unwritten carets on top, the oldest dropped
 *  past LIMIT. */
export function mergeCarets(
  stored: unknown,
  newer: Map<string, Entry>,
  limit = LIMIT,
): Stored {
  const entries = validEntries(stored);
  for (const [path, entry] of newer) {
    entries.delete(path);
    entries.set(path, entry);
  }
  return Object.fromEntries([...entries].slice(-limit));
}

function writeCarets(): void {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = null;
  if (unwritten.size === 0) return;
  const newer = new Map([...unwritten].map((path) => [path, local.get(path)!]));
  unwritten.clear();
  // From the live copy: other windows remember documents too.
  updateUiState("lastCarets", (stored) => mergeCarets(stored, newer));
}

/** `path`'s entry as it is now kept, here or stored. */
function entryOf(path: string): Entry | undefined {
  return local.get(path) ?? validEntries(getUiState("lastCarets")).get(path);
}

/** `path`, as it was at `version`, remembered with `part` over what was
 *  kept of it then (a different version keeps nothing). */
function remember(path: string, version: string, part: Partial<Entry>): void {
  const was = entryOf(path);
  const kept = was && was.version === version ? was : { version };
  local.delete(path);
  local.set(path, { ...kept, ...part, version } as Entry);
  unwritten.add(path);
  writeTimer ??= setTimeout(writeCarets, BATCH_WRITE_MS);
}

/** Remembers that `path`, as it was at `version`, was left at `caret`. */
export function rememberCaret(
  path: string,
  caret: CaretPlace,
  version: string,
): void {
  const part =
    "pos" in caret
      ? { pos: caret.pos, offset: undefined, model: POSITIONS }
      : { offset: caret.offset, pos: undefined, model: undefined };
  remember(path, version, part);
}

/** Remembers where `path`, as it was at `version`, was being read; its top
 *  is no place to remember. */
export function rememberScroll(
  path: string,
  place: ScrollPlace,
  version: string,
): void {
  if (!keeping) return;
  const top = place.block === 0 && place.into < 1;
  remember(path, version, { scroll: top ? undefined : place });
}

/** This window wrote `path`, which was at `was`: its places hold for the
 *  file as written, now at `now`. */
export function placesSaved(
  path: string,
  was: string | null,
  now: string | null,
): void {
  const entry = entryOf(path);
  if (!entry || now === null || entry.version !== was) return;
  remember(path, now, { ...entry, version: now });
}

/** Where `path` was left, if the file is still as it was then. */
export function lastCaret(
  path: string,
  version: string | null,
): CaretPlace | null {
  const entry = version === null ? undefined : entryOf(path);
  if (!entry || entry.version !== version) return null;
  if (whole(entry.pos))
    return entry.model === POSITIONS
      ? { pos: entry.pos! }
      : { pos: entry.pos!, legacy: true };
  return whole(entry.offset) ? { offset: entry.offset! } : null;
}

/** Where `path` was being read, if the file is still as it was then. */
export function lastScroll(
  path: string,
  version: string | null,
): ScrollPlace | null {
  const entry = version === null || !keeping ? undefined : entryOf(path);
  return (entry && entry.version === version && entry.scroll) || null;
}

/**
 * Remembers each caret this window's editors report, and asks again of each
 * shown tab on close: a tab autosaved since was remembered against the old
 * file.
 */
export function useLastPlaces(tabs: DocTab[], enabled: boolean): void {
  // The tabs as of the last commit: a closed tab's editor reports its
  // caret as it unmounts, after the tab has left `tabs`.
  const known = useRef(new Map<string, DocTab>());
  useEffect(() => {
    known.current = new Map(tabs.map((tab) => [tab.id, tab]));
  }, [tabs]);

  useEffect(() => {
    keeping = enabled;
    if (!enabled) return;
    // Tabs never shown keep what was stored: their caret isn't placed yet.
    const shown = new Set<string>();
    const remember = (tabId: string, caret: CaretPlace | null) => {
      const tab = known.current.get(tabId);
      // A Help guide is bundled, not a file the user left.
      if (!caret || !tab?.path || tab.helpDoc || !tab.disk) return;
      shown.add(tabId);
      rememberCaret(tab.path, caret, tab.disk.version);
    };
    const stopSink = setTabCaretSink(remember);
    const stopFlush = onFlush(() => {
      for (const tabId of new Set([...shown, tabInUse()]))
        remember(tabId, readTabCaret(tabId));
      writeCarets();
    });
    return () => {
      stopSink();
      stopFlush();
    };
  }, [enabled]);
}

/** Forgets what wasn't written yet, for tests. */
export function resetLastPlacesForTests(): void {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = null;
  local.clear();
  unwritten.clear();
}
