// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import en from "../../../platform/i18n/locales/en";
import { DEFAULT_SHORTCUTS } from "../../../platform/prefs/shortcut-defaults";
import { uiList } from "../../../platform/storage/ui-state";
import { ShortcutsPage } from "./ShortcutsPage";
import { pageProps } from "./types";

vi.mock("../sections/shortcut-rows", () => ({
  ShortcutRow: ({ label }: { label: string }) => (
    <div className="settings-row">{label}</div>
  ),
  CommandShortcutRow: ({ label }: { label: string }) => (
    <div className="settings-row">{label}</div>
  ),
  FixedShortcutList: ({
    groups,
  }: {
    groups: { items: { label: string }[] }[];
  }) => (
    <div>
      {groups
        .flatMap((g) => g.items)
        .map((i) => (
          <div key={i.label} className="shortcut-fixed-row">
            {i.label}
          </div>
        ))}
    </div>
  ),
}));

// The remembered lists, in memory: what the page keeps through the real
// store is its own (storage/ui-state.ts).
const kept = vi.hoisted(() => new Map<string, string[]>());
vi.mock("../../../platform/storage/ui-state", () => ({
  uiList: (key: string) => kept.get(key) ?? [],
  keepInList: (key: string, item: string, on: boolean) => {
    const rest = (kept.get(key) ?? []).filter((x) => x !== item);
    kept.set(key, on ? [...rest, item] : rest);
  },
}));

beforeEach(() => kept.clear());
afterEach(cleanup);

const fixed = [
  {
    title: "File",
    items: [
      { label: "Save", combos: ["mod+s"] },
      { label: "Print", combos: ["mod+p"] },
    ],
  },
];

function draw() {
  render(
    <ShortcutsPage
      {...pageProps({
        t: en,
        settings: {
          shortcuts: { ...DEFAULT_SHORTCUTS, commandPalette: "mod+k" },
          commandShortcuts: {},
        } as never,
        setSettings: () => {},
        fixedShortcuts: fixed as never,
        pluginCommands: [],
      })}
    />,
  );
}

const search = () =>
  screen.getByRole("searchbox", { name: en.shortcutsSearchPlaceholder });
const rowLabels = () =>
  [...document.querySelectorAll(".settings-row")].map((r) => r.textContent);

it("filters by a command's name", () => {
  draw();
  fireEvent.change(search(), { target: { value: "palette" } });
  expect(rowLabels().length).toBe(1);
  expect(rowLabels()[0]).toMatch(/palette/i);
});

it("filters by its key, typed as ⌘K or ctrl k", () => {
  draw();
  for (const typed of ["⌘K", "ctrl k"]) {
    fireEvent.change(search(), { target: { value: typed } });
    expect(rowLabels().some((l) => /palette/i.test(l ?? ""))).toBe(true);
    expect(rowLabels().length).toBeLessThan(3);
  }
  fireEvent.change(search(), { target: { value: "no such shortcut zzz" } });
  expect(screen.getByText(en.shortcutsSearchNone)).toBeTruthy();
});

it("folds each group on its title, remembered; Fixed shortcuts start folded", async () => {
  draw();
  const group = (title: string) =>
    document.querySelector<HTMLDetailsElement>(
      `details[aria-label="${title}"]`,
    )!;
  expect(group(en.shortcutEditorGroupLabel).open).toBe(true);
  expect(group(en.shortcutFixedGroupLabel).open).toBe(false);
  // Closing a group and opening the fixed ones is remembered.
  const editor = group(en.shortcutEditorGroupLabel);
  editor.open = false;
  fireEvent(editor, new Event("toggle"));
  const fixedGroup = group(en.shortcutFixedGroupLabel);
  fixedGroup.open = true;
  fireEvent(fixedGroup, new Event("toggle"));
  expect(uiList("shortcutsFolded")).toEqual(["editor"]);
  expect(uiList("shortcutsOpened")).toEqual(["fixed"]);
  cleanup();
  draw();
  expect(group(en.shortcutEditorGroupLabel).open).toBe(false);
  expect(group(en.shortcutFixedGroupLabel).open).toBe(true);
});

it("a search opens a folded group it has a match in, without remembering that", () => {
  draw();
  fireEvent.change(search(), { target: { value: "print" } });
  const fixedGroup = document.querySelector<HTMLDetailsElement>(
    `details[aria-label="${en.shortcutFixedGroupLabel}"]`,
  )!;
  expect(fixedGroup.open).toBe(true);
  expect(uiList("shortcutsOpened")).toEqual([]);
});
