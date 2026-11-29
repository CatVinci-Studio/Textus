import { IconButton } from "../engine/controls/IconButton";
import { SettingsIndexing } from "./indexing";
import { pageComponent } from "./builtin-pages";
import { useRef, useState } from "react";
import { useSettings } from "../prefs/SettingsContext";
import { useMarginAvailable } from "../ai/margin/margin-room";
import { usePhoneLayout } from "../engine/controls/usePhoneLayout";
import type { FixedShortcutGroup } from "../registry/fixed-shortcuts";
import { ChevronIcon, CloseIcon } from "../engine/controls/icons";
import {
  SettingsSearchField,
  SettingsSearchIndex,
  SettingsSearchResults,
  type SearchablePage,
  useReveal,
} from "./SettingsSearch";
import type { SearchEntry, SearchMatch } from "./settings-search";
import "./SettingsPanel.css";
import { useSettingsSearch } from "./useSettingsSearch";
import { pageTrail, settingsPage, settingsPages } from "./settings-pages";
import { pageProps } from "./pages/types";
import type { ShortcutCommand, HelpGuide } from "./pages/types";
import { useModalDialog } from "../engine/controls/useModalDialog";
import { usePresenceProps } from "../engine/motion/usePresence";
import { emitMenuEvent } from "../platform/menu-events";
import { listMove } from "../engine/controls/list-keys";

// The settings dialog shell: navigation and search, for every
// platform. On a phone the same panel fills the screen as iOS's Settings
// does: a list of the categories, each pushing its page.

export interface SettingsPanelProps {
  onClose: () => void;
  /** Opens a document in the editor, for the agent.md "edit" button. */
  onOpenFile: (path: string) => void;
  /** Files a settings action deleted (Reset on a customized skill), for
   *  the editor to close their tabs. */
  onFilesDeleted?: (paths: string[]) => void;
  /** The document in front, for what its project sets. */
  docPath?: string | null;
  /** The shortcuts that can't be changed, listed under the ones that can. */
  fixedShortcuts?: FixedShortcutGroup[];
  /** The commands plugins add, under Shortcuts' own. */
  pluginCommands?: ShortcutCommand[];
  /** The page to open at; General when left out. */
  initialCategory?: string;
}

type Category = string;

export function SettingsPanel({
  onClose,
  onOpenFile,
  onFilesDeleted,
  docPath = null,
  fixedShortcuts = [],
  pluginCommands = [],
  initialCategory = "general",
}: SettingsPanelProps) {
  const { settings, setSettings, t } = useSettings();
  // A phone never has a margin, so there is nothing to explain there.
  const marginAvailable = useMarginAvailable();
  const phone = usePhoneLayout();
  const nav = useSettingsNav(initialCategory);
  // Android's Back (Escape) on a phone steps back to Settings' list before
  // leaving Settings; the close button and the dimmed edge still close it.
  // Closing Settings on a phone leaves the keyboard down: the user is
  // going back to the page, not necessarily to typing.
  const modal = useModalDialog(
    () => {
      if (phone && !nav.home) return nav.back();
      onClose();
    },
    true,
    undefined,
    false,
  );
  // Rendered inside a Presence: it goes the way it came.
  const presence = usePresenceProps<HTMLDivElement>();
  const { category, content, setJump } = nav;
  // A phone opened at General starts on the list instead.
  const atHome = phone && nav.home;
  const search = useSettingsSearch();
  const { query, setQuery, searching, setEntries, active, setActive } = search;
  const { matches, searchInput, listId } = search;

  // The guides open as documents, behind this panel - so it gives way.
  const openHelp = (doc: HelpGuide) => {
    onClose();
    emitMenuEvent(`help-doc:${doc}`);
  };

  // The phone's list is flat: a page in a group is named with it
  // ("Appearance › Basics"), or "Basics" alone would read as General's.
  const categories = settingsPages().map((page) => ({
    id: page.id,
    label: pageTrail(page, t),
  }));

  const props = pageProps({
    t,
    settings,
    setSettings,
    phone,
    marginAvailable,
    openPage: nav.open,
    openHelp,
    onOpenFile,
    onFilesDeleted,
    docPath,
    onClose,
    fixedShortcuts,
    pluginCommands,
  });
  const renderCategory = (c: Category, indexing = false) => {
    const page = settingsPage(c);
    if (!page) return null;
    const Page = pageComponent(page);
    return (
      <SettingsIndexing.Provider value={indexing}>
        <Page
          {...props}
          indexing={indexing}
          // Check for Updates on a phone: About, checking at once.
          checkUpdates={c === "about" && initialCategory === "updates"}
        />
      </SettingsIndexing.Provider>
    );
  };
  // Each category, drawn for the index.
  const searchPages: SearchablePage[] = categories.map((c) => ({
    key: c.id,
    name: c.label,
    render: () => renderCategory(c.id, true),
  }));
  const resultGroups = searchPages
    .map((page) => ({
      key: page.key,
      name: page.name,
      matches: matches.filter((m) => m.entry.page === page.key),
    }))
    .filter((group) => group.matches.length > 0);
  const flatMatches = resultGroups.flatMap((group) => group.matches);
  const activeIndex = Math.min(active, Math.max(flatMatches.length - 1, 0));
  const optionId = (index: number) => `${listId}-option-${index}`;

  const pick = (match: SearchMatch | undefined) => {
    if (!match) return;
    setQuery("");
    nav.open(match.entry.page);
    setJump(match.entry);
  };
  const categoryLabel = categories.find((c) => c.id === category)?.label;
  // On a phone the bar names the page and goes back; Done stays.
  const pushed = phone && !atHome && !searching;
  const backLabel = t.settingsTitle;
  // The phone's list leads to pages; it has no current one.
  const current = (id: Category) => !phone && !searching && category === id;

  const layout = (
    <div className="settings-layout" data-nav={nav.direction ?? undefined}>
      {!pushed && (
        <div className="settings-sidebar" key={atHome ? "home" : "side"}>
          <SettingsSearchField
            t={t}
            inputRef={searchInput}
            query={query}
            listId={listId}
            activeId={flatMatches.length ? optionId(activeIndex) : undefined}
            onQueryChange={(next) => {
              setQuery(next);
              setActive(0);
            }}
            onMove={(key) => {
              const moved = listMove(key, activeIndex, flatMatches.length);
              if (moved !== null) setActive(moved);
            }}
            onPick={() => pick(flatMatches[activeIndex])}
            {...search.focusHandlers}
          />
          {(!phone || !searching) && (
            <nav className="settings-nav">
              {categories.map((c) => (
                <button
                  key={c.id}
                  aria-current={current(c.id) ? "page" : undefined}
                  data-label={c.label}
                  className={`settings-nav-item ${current(c.id) ? "settings-nav-item-active" : ""}`}
                  onClick={() => {
                    setQuery("");
                    nav.open(c.id);
                  }}
                >
                  <span className="settings-nav-label" data-label={c.label}>
                    {c.label}
                  </span>
                  {phone && <ChevronIcon className="settings-nav-chevron" />}
                </button>
              ))}
            </nav>
          )}
        </div>
      )}

      {searching ? (
        <div
          className="settings-content"
          key="search"
          role="region"
          aria-label={t.settingsSearchResults}
        >
          <SettingsSearchResults
            t={t}
            groups={resultGroups}
            listId={listId}
            optionId={optionId}
            active={activeIndex}
            onPick={pick}
          />
        </div>
      ) : atHome ? null : (
        <div
          ref={content}
          className="settings-content"
          key={category}
          role="region"
          aria-label={categoryLabel}
        >
          <h1 className="settings-category-title">{categoryLabel}</h1>
          {renderCategory(category)}
        </div>
      )}
      {search.indexing && (
        <SettingsSearchIndex pages={searchPages} onEntries={setEntries} />
      )}
    </div>
  );
  return (
    <div
      {...presence}
      className="tx-backdrop settings-backdrop"
      onClick={onClose}
    >
      <div
        {...modal}
        role="dialog"
        aria-modal="true"
        aria-label={t.settingsTitle}
        className="settings-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-header">
          {pushed && (
            <IconButton
              className="tx-icon-button settings-bar-back"
              label={backLabel ?? t.settingsTitle}
              onClick={nav.back}
            >
              <ChevronIcon className="settings-back-chevron" />
            </IconButton>
          )}
          <span>{pushed ? categoryLabel : t.settingsTitle}</span>
          <IconButton
            className="tx-icon-button settings-close-button"
            label={t.windowClose}
            onClick={onClose}
          >
            <CloseIcon />
          </IconButton>
        </div>

        {layout}
      </div>
    </div>
  );
}

/** Which page Settings shows. A picked search result sets `jump` to go to
 *  its row. `home` is the phone's list of categories, which General is opened
 *  from; `direction` says whether the last move went in or back. */
function useSettingsNav(initialCategory: Category) {
  // "updates" is About, checking.
  const [category, setCategory] = useState<Category>(
    initialCategory === "updates" ? "about" : initialCategory,
  );
  const [jump, setJump] = useState<SearchEntry | null>(null);
  const [home, setHome] = useState(initialCategory === "general");
  const [direction, setDirection] = useState<"push" | "pop" | null>(null);
  const content = useRef<HTMLDivElement>(null);

  useReveal(content, jump, () => setJump(null));

  const open = (id: Category) => {
    setCategory(id);
    setHome(false);
    setDirection("push");
  };
  const back = () => {
    setHome(true);
    setDirection("pop");
  };

  return { category, content, setJump, home, direction, open, back };
}
