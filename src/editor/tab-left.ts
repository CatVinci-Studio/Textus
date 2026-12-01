import type { ScrollPlace } from "../document/last-places";
import type { LeftHistory } from "./left-history";
import { windowTabs } from "../engine/layout/store";
import type { SingleTildeMode } from "../prefs/settings-values";
import type { SourceStretches } from "./markdown/source-parts";
import { holdsMemory, mapSize } from "../utils/memory-table";
import { onFlush } from "../storage/pending-writes";
import { createSubscribers } from "../utils/store";
import { forgetWithTab } from "../utils/tab-scope";
import { memoryLimits, onMemoryLevel } from "../utils/memory-policy";

/** Kept only for a tab still open: an editor going because its tab closed
 *  leaves nothing behind (the window's model drops the tab first). */
const open = (tabId: string) => windowTabs().some((tab) => tab.id === tabId);

/**
 * What a tab's editor leaves as it goes (its tab no longer in front): its
 * document, selection, history and the place being read, for the tab's
 * next editor to open as this one was. The tab owns it, until it closes.
 */
export interface TabLeft {
  /** The file it was (null for a draft): another file in the tab, as a
   *  look replaced, starts afresh. */
  path: string | null;
  /** The text the document stands for: it holds for this text only. */
  markdown: string;
  /** How one tilde was read (Settings › Editing): read another way now,
   *  the text is parsed afresh. */
  singleTilde: SingleTildeMode;
  doc: unknown;
  selection: unknown;
  history: LeftHistory | null;
  /** How `markdown` pairs with `doc`, block for block, when the editor had
   *  worked it out and `doc` was still the one it opened: the next editor
   *  needn't parse a long file again to save it as written. */
  source?: SourceStretches | null;
  /** The hash of the text `history` is for, while its undo file doesn't
   *  have it yet; null once it does (undo-file.ts). */
  unwritten: string | null;
  /** Roughly the bytes it keeps, for the window's budget. */
  bytes: number;
}

/** Where a document is read: its scroll at a pane width and a zoom, and
 *  the block at the top for another width or zoom. */
export interface Reading {
  top: number;
  width: number;
  place: ScrollPlace | null;
  /** The zoom it was read at (zoomed together, a document out of sight
   *  is zoomed too); none, the one it is drawn at. */
  zoom?: number;
}

/** The find bar as its tab's editor left it. */
interface FindLeft {
  open: boolean;
  query: string;
  replacement: string;
  caseSensitive: boolean;
  useRegex: boolean;
  replaceOpen: boolean;
}

const left = new Map<string, TabLeft>();
const readings = new Map<string, Reading>();
const finds = new Map<string, FindLeft>();

/** What a tab's source view leaves: its state as CodeMirror writes it out
 *  (the text, selection and undo history) and where it was scrolled to,
 *  as CodeMirror's own effect that takes a view back there. */
interface SourceLeft {
  /** Its text is `state.doc`. */
  state: { doc: string };
  scroll: unknown;
}
/** A source view's state as JSON: its text, and its history and selection
 *  taken as weighing as much again. */
const sourceBytes = (kept: SourceLeft) => kept.state.doc.length * 4;
const sources = new Map<string, SourceLeft>();
// The document is kept as JSON too: counted as its text.
holdsMemory("tabs left: editors", () => ({
  ...mapSize(left, (kept) => kept.markdown.length),
  bytes: [...left.values()].reduce((sum, kept) => sum + kept.bytes, 0),
}));
holdsMemory("tabs left: readings", () => mapSize(readings, () => 0));
holdsMemory("tabs left: find bars", () => mapSize(finds, () => 0));
holdsMemory("tabs left: source views", () =>
  mapSize(sources, (kept) => kept.state.doc.length),
);

/** Kept for `tabId` while it is open: let go as it closes (tab-scope.ts). */
const keptFor = (tabId: string) =>
  forgetWithTab(tabId, "tab-left", () => forgetLeft(tabId));

export function leaveSource(tabId: string, kept: SourceLeft): void {
  if (!open(tabId)) return;
  keptFor(tabId);
  sources.delete(tabId);
  sources.set(tabId, kept);
  fit();
}

/** What `tabId`'s last source view left, if the tab still reads `text`. */
export function sourceLeftBy(tabId: string, text: string): SourceLeft | null {
  const kept = sources.get(tabId);
  return kept?.state.doc === text ? kept : null;
}

export function leaveFind(tabId: string, find: FindLeft): void {
  if (!open(tabId)) return;
  keptFor(tabId);
  finds.set(tabId, find);
}

export const findLeft = (tabId: string): FindLeft | null =>
  finds.get(tabId) ?? null;

/** The pane's part of what is left: it is the one that sees the scroll. */
export function leaveReading(tabId: string, reading: Reading): void {
  if (!open(tabId)) return;
  keptFor(tabId);
  readings.set(tabId, reading);
}

export const readingLeft = (tabId: string): Reading | null =>
  readings.get(tabId) ?? null;

/** Told of what a tab lets go of for good (undo-file.ts writes its
 *  history): its close, the window's, or its kept state let go. */
const lettingGo = createSubscribers<[state: TabLeft]>();
export const onLetGo = lettingGo.subscribe;
function letGo(state: TabLeft | undefined): void {
  if (!state) return;
  lettingGo.publish(state);
  state.unwritten = null;
}
// The window going sends what its tabs still hold unwritten.
onFlush(() => {
  for (const state of left.values()) letGo(state);
});

/** What the tab's editor left as it went: kept while the tab is open,
 *  let go at once when the editor went with its tab. */
export function leaveTab(tabId: string, state: TabLeft): void {
  if (!open(tabId)) return letGo(state);
  keptFor(tabId);
  // Last in the map: the longest unseen are first.
  left.delete(tabId);
  left.set(tabId, state);
  fit();
}

/**
 * The window's kept states within its budget (memory-policy.ts): past it
 * the tabs unseen longest keep their text and place only, their editor's
 * state let go (its history to its undo file) and their source view's
 * dropped - opened again, the text is read afresh.
 */
function fit(): void {
  let total = 0;
  for (const kept of left.values()) total += kept.bytes;
  for (const kept of sources.values()) total += sourceBytes(kept);
  const budget = memoryLimits().tabsLeftBytes;
  for (const [tabId, kept] of left) {
    if (total <= budget) return;
    letGo(kept);
    left.delete(tabId);
    total -= kept.bytes;
  }
  for (const [tabId, kept] of sources) {
    if (total <= budget) return;
    sources.delete(tabId);
    total -= sourceBytes(kept);
  }
}
onMemoryLevel((_level, tighter) => {
  if (tighter) fit();
});

/** What `tabId`'s last editor left, if the tab still reads `markdown`. */
export function leftBy(tabId: string, markdown: string): TabLeft | null {
  const state = left.get(tabId);
  return state?.markdown === markdown ? state : null;
}

/** What `tabId`'s last editor left for the file at `path`, read the way
 *  the next editor reads one tilde, whatever its text now: a change made meanwhile (in source mode) is applied over it
 *  as one more step. */
export function leftAtAll(
  tabId: string,
  path: string | null,
  singleTilde: SingleTildeMode,
): TabLeft | null {
  const state = left.get(tabId);
  return state?.path === path && state.singleTilde === singleTilde
    ? state
    : null;
}

/** The tab closed (its scope let go of it): what it kept goes, its
 *  history to its undo file. */
function forgetLeft(tabId: string): void {
  letGo(left.get(tabId));
  left.delete(tabId);
  readings.delete(tabId);
  finds.delete(tabId);
  sources.delete(tabId);
}
