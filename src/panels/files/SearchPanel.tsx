import { HeadingMatches } from "./HeadingMatches";
import { isError } from "../../platform/utils/error-text";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { fs } from "../../platform/ipc";
import { useSettings } from "../../platform/prefs/SettingsContext";
import { FileIcon } from "../../ui/controls/file-icons";
import { basename } from "../../platform/utils/path";
import { FileSearch } from "./FileSearch";
import type { SearchHitPlace } from "./tree-shared";
import "./FileTree.css";
import "./search-panel.css";
import { FOLDER_SEARCH_REST_MS } from "../../platform/utils/timing";

interface TextHit {
  path: string;
  rel: string;
  line: number;
  text: string;
}

type TextState =
  | { kind: "idle" }
  | { kind: "loading" }
  /** `needle`: what these hits were found for; `stale` while the next
   *  search runs. */
  | {
      kind: "ready";
      hits: TextHit[];
      truncated: boolean;
      needle: string;
      stale?: boolean;
    }
  | { kind: "failed"; tooBroad: boolean };

/**
 * The sidebar's Search page, as VS Code's: one box over the folder the
 * tree shows - the files whose names match, then the documents' lines
 * holding the text (read by the backend's fd-style walk).
 */
export function SearchPanel({
  root,
  onOpen,
  focusRequest,
  onFocusHandled,
  front,
}: {
  root: string;
  onOpen: (path: string, at?: SearchHitPlace) => void;
  focusRequest: boolean;
  onFocusHandled: () => void;
  /** The document in front, whose headings are searched too. */
  front?: { content: string; tabId: string } | null;
}) {
  const [query, setQuery] = useState("");
  return (
    <div className="search-panel">
      <FileSearch
        root={root}
        refreshKey={0}
        query={query}
        onQueryChange={setQuery}
        onOpen={onOpen}
        focusRequest={focusRequest}
        onFocusHandled={onFocusHandled}
      >
        {front && (
          <HeadingMatches
            content={front.content}
            tabId={front.tabId}
            query={query}
          />
        )}
        <TextMatches root={root} query={query} onOpen={onOpen} />
      </FileSearch>
    </div>
  );
}

function useTextSearch(root: string, query: string): TextState {
  const [state, setState] = useState<TextState>({ kind: "idle" });
  useEffect(() => {
    const needle = query.trim();
    if (!needle) {
      setState({ kind: "idle" });
      return;
    }
    let cancelled = false;
    // The last hits stay, dimmed, while the next search runs: no flicker
    // of an empty list at each key.
    setState((prev) =>
      prev.kind === "ready" ? { ...prev, stale: true } : { kind: "loading" },
    );
    const timer = setTimeout(() => {
      fs.searchFolderText(root, needle).then(
        (result) =>
          !cancelled && setState({ kind: "ready", ...result, needle }),
        (err: unknown) =>
          !cancelled &&
          setState({
            kind: "failed",
            tooBroad: isError(err, "tooBroad"),
          }),
      );
    }, FOLDER_SEARCH_REST_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [root, query]);
  return state;
}

/** `text` with each case-blind occurrence of `needle` marked. */
function marked(text: string, needle: string) {
  const lower = text.toLowerCase();
  const find = needle.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  for (let at = lower.indexOf(find); at >= 0; at = lower.indexOf(find, from)) {
    parts.push(text.slice(from, at));
    parts.push(
      <mark key={at} className="tx-hit">
        {text.slice(at, at + find.length)}
      </mark>,
    );
    from = at + find.length;
  }
  parts.push(text.slice(from));
  return parts;
}

function TextMatches({
  root,
  query,
  onOpen,
}: {
  root: string;
  query: string;
  onOpen: (path: string, at?: SearchHitPlace) => void;
}) {
  const { t } = useSettings();
  const state = useTextSearch(root, query);
  // One group per document, in the walk's order.
  const groups = useMemo(() => {
    const byPath = new Map<string, TextHit[]>();
    if (state.kind === "ready")
      for (const hit of state.hits) {
        const group = byPath.get(hit.path);
        if (group) group.push(hit);
        else byPath.set(hit.path, [hit]);
      }
    return [...byPath.values()];
  }, [state]);
  // Marked with what they were found for, not what is typed since.
  const needle = state.kind === "ready" ? state.needle : query.trim();
  const note =
    state.kind === "failed"
      ? state.tooBroad
        ? t.treeSearchTooBroad
        : t.treeSearchFailed
      : state.kind !== "ready" || state.stale
        ? t.treeSearchIndexing
        : groups.length === 0
          ? t.searchTextNone
          : null;
  return (
    <section
      className="search-text"
      aria-label={t.searchTextHeading}
      aria-busy={state.kind === "ready" && state.stale ? true : undefined}
    >
      <h3 className="tx-list-heading">{t.searchTextHeading}</h3>
      {groups.map((hits) => (
        <div key={hits[0].path} className="search-text-file">
          <button
            type="button"
            className="tree-row search-text-name"
            title={hits[0].rel}
            onClick={() => onOpen(hits[0].path)}
          >
            <FileIcon name={hits[0].path} className="tree-icon" />
            <span className="tx-truncate tree-label">
              {basename(hits[0].path)}
            </span>
            <span className="tx-badge found-count">{hits.length}</span>
          </button>
          {hits.map((hit) => (
            <button
              key={hit.line}
              type="button"
              className="tree-row search-text-line"
              // Search counts lines from 1, a place from 0.
              onClick={() =>
                onOpen(hit.path, { line: hit.line - 1, found: needle })
              }
            >
              <span className="tx-truncate search-text-snippet">
                {marked(hit.text, needle)}
              </span>
            </button>
          ))}
        </div>
      ))}
      {note && <div className="tx-list-note">{note}</div>}
      {state.kind === "ready" && state.truncated && (
        <div className="tx-list-note">{t.searchTextCapped}</div>
      )}
    </section>
  );
}
