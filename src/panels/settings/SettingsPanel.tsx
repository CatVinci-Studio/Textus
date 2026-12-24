import { Overlay } from "../../ui/controls/Overlay";
import { IconButton } from "../../ui/controls/IconButton";
import { pageComponent, searchablePages } from "./builtin-pages";
import { useRef, useState } from "react";
import { useSettings } from "../../platform/prefs/SettingsContext";
import { useMarginAvailable } from "../ai/margin/margin-room";
import { usePhoneLayout } from "../../ui/controls/usePhoneLayout";
import type { FixedShortcutGroup } from "../../ui/registry/fixed-shortcuts";
import { ChevronIcon, CloseIcon } from "../../ui/controls/icons";
import {
  SettingsSearchField,
  SettingsSearchIndex,
  SettingsSearchResults,
  useReveal,
} from "./SettingsSearch";
import type { SearchEntry, SearchMatch } from "./settings-search";
import "./SettingsPanel.css";
import { PhoneSettingsList } from "./PhoneSettingsList";
import { useSettingsSearch } from "./useSettingsSearch";
import { pageTrail, settingsPage, settingsPages } from "./settings-pages";
import { pageProps } from "./pages/types";
import type { ShortcutCommand, HelpGuide } from "./pages/types";
import { useModalDialog } from "../../ui/controls/useModalDialog";
import { usePresenceProps } from "../../ui/motion/usePresence";
import { runAppCommand } from "../../ui/registry/commands";
import { listMove } from "../../ui/controls/list-keys";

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
  initialCategory = "common",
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
    runAppCommand(`help-doc:${doc}`);
  };

  // A page's name with its group's ("Appearance › Interface and text"): the list's on
  // the desktop, the bar's over a page on a phone, where the list puts
  // the group in a heading instead.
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
  // Check for Updates on a phone: About, checking at once.
  const pagePropsFor = (c: Category) => ({
    ...props,
    checkUpdates: c === "about" && initialCategory === "updates",
  });
  const renderCategory = (c: Category) => {
    const page = settingsPage(c);
    if (!page) return null;
    const Page = pageComponent(page);
    return <Page {...pagePropsFor(c)} />;
  };
  const searchPages = searchablePages(
    (page) => pageTrail(page, t),
    (page) => pagePropsFor(page.id),
  );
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
          {phone && !searching && (
            <PhoneSettingsList
              t={t}
              onOpen={(id) => {
                setQuery("");
                nav.open(id);
              }}
            />
          )}
          {!phone && (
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
    <Overlay layer="modal">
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
    </Overlay>
  );
}

/** Which page Settings shows. A picked search result sets `jump` to go to
 *  its row. `home` is the phone's list of categories, which Common is opened
 *  from; `direction` says whether the last move went in or back. */
function useSettingsNav(initialCategory: Category) {
  // "updates" is About, checking.
  const [category, setCategory] = useState<Category>(
    initialCategory === "updates" ? "about" : initialCategory,
  );
  const [jump, setJump] = useState<SearchEntry | null>(null);
  const [home, setHome] = useState(initialCategory === "common");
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
