import { useState, type ReactNode } from "react";
import type { SettingsPageProps, ShortcutCommand } from "../pages/types";
import { SettingsGroup } from "../pages/SettingsGroup";
import {
  type HeadingAction,
  type ShortcutAction,
} from "../../../platform/prefs/SettingsContext";
import {
  CommandShortcutRow,
  ShortcutRow,
  FixedShortcutList,
} from "./shortcut-rows";
import { actionLabels, headingLabels } from "../../../platform/prefs/key-owner";
import { SearchField } from "../../../ui/controls/SearchField";
import { keepInList, uiList } from "../../../platform/storage/ui-state";
import { shortcutMatches } from "../shortcut-search";

/** One group's row: what it is called, the keys it has (for the search), and
 *  its recorder. */
interface Row {
  key: string;
  label: string;
  combos: string[];
  node: ReactNode;
}

/** Folded groups are remembered: the fixed shortcuts start folded, so what
 *  is remembered for them is that they were opened; the others start open. */
const FOLDED_BY_DEFAULT = new Set(["fixed"]);

function useFolds() {
  const [folded, setFolded] = useState(() => uiList("shortcutsFolded"));
  const [opened, setOpened] = useState(() => uiList("shortcutsOpened"));
  const isOpen = (id: string) =>
    FOLDED_BY_DEFAULT.has(id) ? opened.includes(id) : !folded.includes(id);
  const set = (id: string, open: boolean) => {
    if (FOLDED_BY_DEFAULT.has(id)) {
      keepInList("shortcutsOpened", id, open);
      setOpened((list) => [
        ...list.filter((x) => x !== id),
        ...(open ? [id] : []),
      ]);
    } else {
      keepInList("shortcutsFolded", id, !open);
      setFolded((list) => [
        ...list.filter((x) => x !== id),
        ...(open ? [] : [id]),
      ]);
    }
  };
  return { isOpen, set };
}

/** Shortcuts: a search over names and keys, then the ones that can be
 *  changed, by group - the plugins' commands last among them - then the fixed
 *  ones, folded. Each group folds on its title. */
export function ShortcutsPage({
  t,
  settings,
  setSettings,
  fixedShortcuts,
  pluginCommands,
}: SettingsPageProps) {
  const [query, setQuery] = useState("");
  const folds = useFolds();
  const labels = actionLabels(t);
  const keyOf = (command: ShortcutCommand) =>
    settings.commandShortcuts[command.id] ?? command.shortcut ?? "";
  const action = (a: ShortcutAction): Row => ({
    key: a,
    label: labels[a],
    combos: [settings.shortcuts[a] ?? ""],
    node: (
      <ShortcutRow
        key={a}
        label={labels[a]}
        action={a}
        shortcuts={settings.shortcuts}
        setSettings={setSettings}
        t={t}
        fixed={fixedShortcuts}
      />
    ),
  });
  // Most used first: finding, moving between tabs, the window's panels and
  // modes, then the AI's keys.
  const groups: { id: string; title: string; rows: Row[] }[] = [
    {
      id: "editor",
      title: t.shortcutEditorGroupLabel,
      rows: (
        [
          "commandPalette",
          "findReplace",
          "searchFiles",
          "showFiles",
          "showOutline",
          "nextTab",
          "previousTab",
        ] satisfies ShortcutAction[]
      ).map(action),
    },
    {
      id: "view",
      title: t.settingsViewGroup,
      rows: (
        [
          "toggleSidebar",
          "toggleAgentPanel",
          "toggleSplitView",
          "toggleSourceMode",
          "toggleReadOnly",
          "toggleTypewriterMode",
          "toggleZenMode",
          "toggleAppearance",
          "splitEditor",
        ] satisfies ShortcutAction[]
      ).map(action),
    },
    {
      id: "ai",
      title: t.shortcutAiGroupLabel,
      rows: (
        [
          "toggleTextusAi",
          "triggerCompletion",
          "triggerGrammarCheck",
          "toggleFloatingChat",
        ] satisfies ShortcutAction[]
      ).map(action),
    },
    {
      id: "headings",
      title: t.shortcutHeadingsGroupLabel,
      rows: Object.entries(headingLabels(t)).map(([a, label]) => ({
        key: a,
        label,
        combos: [settings.shortcuts[a as HeadingAction] ?? ""],
        node: (
          <ShortcutRow
            key={a}
            label={label}
            action={a as HeadingAction}
            shortcuts={settings.shortcuts}
            setSettings={setSettings}
            t={t}
            fixed={fixedShortcuts}
          />
        ),
      })),
    },
    {
      id: "plugins",
      title: t.menuPlugins,
      rows: pluginCommands.map((command) => ({
        key: command.id,
        label: command.title,
        combos: [keyOf(command)],
        node: (
          <CommandShortcutRow
            key={command.id}
            label={command.title}
            command={command.id}
            fallback={command.shortcut}
            overrides={settings.commandShortcuts}
            setOverrides={(commandShortcuts) =>
              setSettings({ commandShortcuts })
            }
            others={pluginCommands
              .filter((other) => other.id !== command.id && keyOf(other))
              .map((other) => ({ label: other.title, combo: keyOf(other) }))}
            shortcuts={settings.shortcuts}
            t={t}
            fixed={fixedShortcuts}
          />
        ),
      })),
    },
  ];
  const searching = query.trim() !== "";
  const fixed = fixedShortcuts
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        shortcutMatches(query, item.label, item.combos),
      ),
    }))
    .filter((group) => group.items.length > 0);
  const shown = groups
    .map((g) => ({
      ...g,
      rows: g.rows.filter((r) => shortcutMatches(query, r.label, r.combos)),
    }))
    .filter((g) => g.rows.length > 0);
  // A search opens every fold it has something in; typing leaves what is
  // remembered alone.
  const fold = (id: string) => ({
    open: searching || folds.isOpen(id),
    onToggle: (open: boolean) => !searching && folds.set(id, open),
  });
  return (
    <>
      <div role="search" className="shortcut-search">
        <SearchField
          className="settings-search"
          aria-label={t.shortcutsSearchPlaceholder}
          placeholder={t.shortcutsSearchPlaceholder}
          size={1}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault();
              setQuery("");
            }
          }}
        />
      </div>
      {searching && shown.length === 0 && fixed.length === 0 && (
        <p className="tx-list-note">{t.shortcutsSearchNone}</p>
      )}
      {shown.map((g) => (
        <SettingsGroup key={g.id} title={g.title} evenRows fold={fold(g.id)}>
          {g.rows.map((r) => r.node)}
        </SettingsGroup>
      ))}
      {fixed.length > 0 && (
        <SettingsGroup title={t.shortcutFixedGroupLabel} fold={fold("fixed")}>
          <FixedShortcutList groups={fixed} />
        </SettingsGroup>
      )}
    </>
  );
}
