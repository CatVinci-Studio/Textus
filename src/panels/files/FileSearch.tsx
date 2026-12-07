import { isError } from "../../platform/utils/error-text";
import { fill } from "../../platform/i18n/fill";
import { tabElement } from "../../ui/layout/tab-element";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { fs } from "../../platform/ipc";
import { onPluginEvent } from "../plugins/app-bridge";
import { ENTRY_TRASHED_EVENT } from "../../platform/utils/events";
import {
  entriesChangedUnder,
  onDiskChanged,
} from "../../platform/disk-changes";
import { useSettings } from "../../platform/prefs/SettingsContext";
import { SearchField } from "../../ui/controls/SearchField";
import { PathText } from "../../ui/controls/PathText";
import { FileIcon } from "../../ui/controls/file-icons";
import { localeOf } from "../../platform/i18n/langs";
import { nameCollator } from "../../platform/utils/name-order";
import {
  matchFiles,
  searchEntries,
  searchScope,
  subscribeSearchScope,
  type SearchEntry,
} from "./file-search";
import { pinyinEngine } from "../../platform/utils/pinyin";
import type { Strings } from "../../platform/i18n/strings";
import { isImeKey } from "../../platform/utils/ime";
import { listMove } from "../../ui/controls/list-keys";

/** The index is built again on the next focus of the box once a file
 *  under the folder came or went: the disk hub follows the open folder
 *  whole, and as the window comes back from another app tells of what it
 *  couldn't follow. A plugin's own folder is told by its events. */
let filesChanged = true;
let indexedRoot: string | null = null;
const markChanged = () => {
  filesChanged = true;
};
/** Heard from the first index built. */
let hearing = false;
function hear(): void {
  if (hearing) return;
  hearing = true;
  onDiskChanged((changed) => {
    if (indexedRoot && entriesChangedUnder(changed, indexedRoot)) markChanged();
  });
}
if (typeof window !== "undefined")
  window.addEventListener(ENTRY_TRASHED_EVENT, markChanged);
for (const name of ["fileCreate", "fileRename", "fileDelete"] as const)
  onPluginEvent(name, markChanged);

type IndexState =
  | { kind: "none" }
  | { kind: "loading" }
  | { kind: "ready"; entries: SearchEntry[]; truncated: boolean }
  | { kind: "tooBroad" }
  | { kind: "failed" };

/**
 * The folder's files, indexed on first focus, on a later focus once a file
 * came or went, or when `refreshKey` moves. Old results stay until new ones arrive.
 */
function useFolderIndex(
  root: string,
  refreshKey: number,
  collator: Intl.Collator,
) {
  const [index, setIndex] = useState<IndexState>({ kind: "none" });
  const builtFor = useRef<string | null>(null);
  const request = useRef(0);

  // Another folder, Refresh or sort order: the index no longer stands.
  useEffect(() => {
    builtFor.current = null;
    request.current++;
    setIndex({ kind: "none" });
  }, [root, refreshKey, collator]);

  const ensure = useCallback(() => {
    if (!filesChanged && builtFor.current === root) return;
    hear();
    filesChanged = false;
    builtFor.current = root;
    indexedRoot = root;
    const id = ++request.current;
    setIndex((prev) => (prev.kind === "ready" ? prev : { kind: "loading" }));
    Promise.all([
      fs.indexFolder(root),
      pinyinEngine.load().catch(() => null),
    ]).then(
      ([result]) => {
        if (id !== request.current) return;
        setIndex({
          kind: "ready",
          entries: searchEntries(result.files, collator),
          truncated: result.truncated,
        });
      },
      (err: unknown) => {
        if (id !== request.current) return;
        builtFor.current = null;
        filesChanged = true;
        setIndex({
          kind: isError(err, "tooBroad") ? "tooBroad" : "failed",
        });
      },
    );
  }, [root, collator]);

  return { index, ensure };
}

/** The editor in front, for Esc to hand the keyboard back to: source
 *  mode's (also split view's left pane) before the rendered one. */
function focusEditor() {
  const tab = tabElement();
  const editor = [".source-view .cm-content", ".ProseMirror"]
    .flatMap((selector) => [
      ...(tab?.querySelectorAll<HTMLElement>(selector) ?? []),
    ])
    .find((el) => el.getClientRects().length > 0 && el.isContentEditable);
  editor?.focus({ preventScroll: true });
}

/** The files matching the query, a beat behind the keystroke
 *  so a large index can't hold up typing. */
function useFileMatches(
  index: ReturnType<typeof useFolderIndex>["index"],
  query: string,
) {
  const deferredQuery = useDeferredValue(query);
  // The tree's filter holds here too.
  const scope = useSyncExternalStore(subscribeSearchScope, searchScope);
  // Bumped once a large index's pinyin keys are all in: asked again.
  const [pinyinReady, setPinyinReady] = useReducer((n: number) => n + 1, 0);
  // The index as of its pinyin keys: the same query finds more once they
  // are in.
  const searched = useMemo(
    () => ({ index, pinyinReady }),
    [index, pinyinReady],
  );
  return useMemo(
    () =>
      searched.index.kind === "ready"
        ? matchFiles(
            searched.index.entries,
            deferredQuery,
            scope,
            undefined,
            setPinyinReady,
          )
        : [],
    [searched, deferredQuery, scope],
  );
}

export function FileSearch({
  root,
  refreshKey,
  query,
  onQueryChange,
  onOpen,
  focusRequest,
  onFocusHandled,
  children,
}: {
  root: string;
  refreshKey: number;
  query: string;
  onQueryChange: (query: string) => void;
  onOpen: (path: string) => void;
  /** Set by the search shortcut: take the keyboard once mounted. */
  focusRequest: boolean;
  onFocusHandled: () => void;
  /** More results, under the files' (the text found in them). */
  children?: ReactNode;
}) {
  const { t, settings } = useSettings();
  const collator = nameCollator(localeOf(settings.language));
  const input = useRef<HTMLInputElement>(null);
  const { index, ensure } = useFolderIndex(root, refreshKey, collator);
  const [selected, setSelected] = useState(0);

  // The folder changed while the box has the keyboard: no focus event is
  // coming, so index now.
  useEffect(() => {
    if (document.activeElement === input.current) ensure();
  }, [ensure, refreshKey]);

  useEffect(() => {
    if (!focusRequest) return;
    input.current?.focus();
    input.current?.select();
    onFocusHandled();
  }, [focusRequest, onFocusHandled]);

  const matches = useFileMatches(index, query);
  const active = Math.min(selected, Math.max(matches.length - 1, 0));
  const listId = useId();

  const open = (entry: SearchEntry | undefined) => {
    if (entry) onOpen(entry.path);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeKey(e)) return;
    const moved = listMove(e.key, active, matches.length, false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (moved !== null) setSelected(moved);
    } else if (e.key === "Enter") {
      e.preventDefault();
      open(matches[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onQueryChange("");
      focusEditor();
    }
  };

  const searching = query.trim() !== "";

  return (
    <>
      <div className="tx-pane-row file-search-bar">
        <SearchField
          ref={input}
          value={query}
          placeholder={t.searchPlaceholder}
          aria-label={t.searchPlaceholder}
          // A combobox: the focus stays in the box while ↑/↓ move
          // through the results, which a screen reader follows here.
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={searching}
          aria-controls={searching ? listId : undefined}
          aria-activedescendant={
            searching && matches.length > 0 ? `${listId}-${active}` : undefined
          }
          onFocus={ensure}
          onChange={(e) => {
            onQueryChange(e.target.value);
            setSelected(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {searching && <h3 className="tx-list-heading">{t.searchNamesHeading}</h3>}
      {searching && (
        <div
          id={listId}
          className="file-search-results"
          role="listbox"
          aria-label={t.searchNamesHeading}
        >
          {matches.map((entry, i) => (
            <button
              key={entry.path}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              tabIndex={-1}
              className={`tree-row file-search-row ${i === active ? "tree-row-active" : ""}`}
              title={entry.rel}
              // Keeps the keyboard in the box, so ↑/↓ and Enter go on
              // working after a click.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setSelected(i);
                open(entry);
              }}
            >
              <FileIcon name={entry.name} className="tree-icon" />
              <span className="file-search-text">
                <span className="tx-truncate tree-label">{entry.name}</span>
                {entry.folder && (
                  <span className="file-search-folder">
                    <PathText path={entry.folder} />
                  </span>
                )}
              </span>
            </button>
          ))}
          <SearchNote index={index} matched={matches.length > 0} t={t} />
        </div>
      )}
      {searching && children}
    </>
  );
}

function SearchNote({
  index,
  matched,
  t,
}: {
  index: IndexState;
  matched: boolean;
  t: Strings;
}) {
  const note =
    index.kind === "tooBroad"
      ? t.treeSearchTooBroad
      : index.kind === "failed"
        ? t.treeSearchFailed
        : index.kind !== "ready"
          ? t.treeSearchIndexing
          : !matched
            ? t.treeSearchNoMatches
            : null;
  return (
    <>
      {note && <div className="tx-list-note">{note}</div>}
      {index.kind === "ready" && index.truncated && (
        <div className="tx-list-note">
          {fill(t.treeSearchCapped, { n: String(index.entries.length) })}
        </div>
      )}
    </>
  );
}
