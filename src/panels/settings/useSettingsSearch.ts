import {
  startTransition,
  useCallback,
  useDeferredValue,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useKeyScope } from "../../platform/utils/keys/useKeyScope";
import { useWindowEvent } from "../../platform/utils/hooks/useWindowEvent";
import { TOGGLE_FIND_REPLACE_EVENT } from "../../platform/utils/events";
import { matchEntries, type SearchEntry } from "./settings-search";

/** The search box: while it holds a query its results stand in for the page,
 *  and picking one goes to the row. */
/** The search box, which Ctrl/⌘+F (and Edit › Find) focuses while
 *  Settings `owns` the keys. */
function useFindKey(owns: () => boolean) {
  const searchInput = useRef<HTMLInputElement>(null);
  const focusSearch = useCallback(() => {
    searchInput.current?.focus();
    searchInput.current?.select();
  }, []);
  // Ctrl/⌘+F finds in Settings while it is open, not in the document behind
  // it: a scope over the window's keys (Edit › Find's own key included).
  // Opened with Settings, and kept in that place: a dialog opened from
  // Settings stays over it whatever Settings draws next.
  useKeyScope(true, {
    key: (press) => {
      if (press.combo !== "mod+f" || !owns()) return false;
      focusSearch();
      return true;
    },
  });
  useWindowEvent(TOGGLE_FIND_REPLACE_EVENT, () => owns() && focusSearch());

  return searchInput;
}

export function useSettingsSearch(
  /** Whether ⌘F is Settings' now (its tab in use); always, as a sheet. */
  owns: () => boolean = () => true,
) {
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const deferredQuery = useDeferredValue(query);
  const [entries, setEntries] = useState<SearchEntry[]>([]);
  const [active, setActive] = useState(0);
  // The pages are read while the box has the keys, so the first letter
  // typed finds them read already.
  const [focused, setFocused] = useState(false);
  const searchInput = useFindKey(owns);
  const listId = useId();
  const matches = useMemo(
    () => matchEntries(entries, deferredQuery),
    [entries, deferredQuery],
  );

  return {
    query,
    setQuery,
    searching,
    setEntries,
    active,
    setActive,
    matches,
    searchInput,
    listId,
    /** Whether the pages are read for the search now. */
    indexing: searching || focused,
    focusHandlers: {
      // Drawn in slices, the box answering the keys meanwhile.
      onFocus: () => startTransition(() => setFocused(true)),
      onBlur: () => setFocused(false),
    },
  };
}
