import { describe, expect, it } from "vitest";
import en from "../i18n/locales/en";
import { defaultShortcuts } from "../prefs/shortcut-defaults";
import { COMMANDS, MENU_ITEMS, tableShortcuts } from "./command-table";
import BEFORE from "./menu-1.4.11.json";

/** Rebindable since, on keys nothing had. */
const SHORTCUTS_SINCE: Record<string, string> = {
  toggleReadOnly: "mod+shift+r",
  toggleAppearance: "mod+shift+d",
};

/** 1.4.11's rebindable keys (its shortcut-defaults.ts), `ctrl` standing
 *  for Ctrl on a Mac and `mod` elsewhere. */
const SHORTCUTS_BEFORE: Record<string, string> = {
  triggerCompletion: "mod+shift+space",
  triggerGrammarCheck: "mod+shift+g",
  toggleFloatingChat: "mod+shift+k",
  toggleTextusAi: "",
  toggleSidebar: "mod+\\",
  toggleAgentPanel: "mod+shift+l",
  toggleSplitView: "mod+shift+e",
  toggleZenMode: "mod+shift+j",
  splitEditor: "mod+alt+s",
  commandPalette: "mod+shift+p",
  toggleSourceMode: "mod+/",
  toggleTypewriterMode: "",
  findReplace: "mod+f",
  searchFiles: "mod+shift+o",
  showFiles: "",
  showOutline: "",
  nextTab: "ctrl+tab",
  previousTab: "ctrl+shift+tab",
  setHeading1: "mod+1",
  setHeading2: "mod+2",
  setHeading3: "mod+3",
  setHeading4: "mod+4",
  setHeading5: "mod+5",
  setHeading6: "mod+6",
  setParagraph: "",
};

interface Item {
  id?: string;
  predefined?: string;
  keys?: string;
  alsoKeys?: string[];
  setting?: string;
}

/** Every item of a menu table, however deep. */
function items(node: unknown): Item[] {
  if (Array.isArray(node)) return node.flatMap(items);
  if (!node || typeof node !== "object") return [];
  const own = node as Item & { items?: unknown };
  return own.items ? items(own.items) : own.id || own.predefined ? [own] : [];
}

describe("the command table", () => {
  it("has every menu item 1.4.11 had, on the key it had", () => {
    const now = new Map(
      MENU_ITEMS.map((item) => [
        item.id ?? `predefined:${item.predefined}`,
        item,
      ]),
    );
    for (const was of items(BEFORE.bar)) {
      const key = was.id ?? `predefined:${was.predefined}`;
      const item = now.get(key);
      expect(item, key).toBeDefined();
      expect(item?.keys, key).toEqual(was.keys);
      expect(item?.alsoKeys, key).toEqual(was.alsoKeys);
      // A key of its own since, where it had none.
      if (was.setting || !(`${item?.setting}` in SHORTCUTS_SINCE))
        expect(item?.setting, key).toEqual(was.setting);
    }
  });

  it("has every shortcut 1.4.11's Settings could rebind, on its default", () => {
    const now = { ...SHORTCUTS_BEFORE, ...SHORTCUTS_SINCE };
    expect(tableShortcuts(true)).toEqual(now);
    expect(defaultShortcuts(false)).toEqual(
      Object.fromEntries(
        Object.entries(now).map(([name, keys]) => [
          name,
          keys.replace(/^ctrl\+/, "mod+"),
        ]),
      ),
    );
  });

  it("names each command once, and each setting once", () => {
    const twice = (names: (string | undefined)[]) =>
      names.filter((name, i) => name && names.indexOf(name) !== i);
    expect(twice(COMMANDS.map((command) => command.id))).toEqual([]);
    expect(twice(COMMANDS.map((command) => command.setting))).toEqual([]);
  });

  it("names only strings the UI has", () => {
    const strings: Record<string, unknown> = en;
    expect(
      COMMANDS.filter(
        (command) => typeof strings[command.label] !== "string",
      ).map((command) => command.id),
    ).toEqual([]);
  });

  it("gives a key of its own to Heading 1-6 and Paragraph among the blocks", () => {
    expect(
      COMMANDS.filter(
        (command) => command.setting && command.id.startsWith("insert-block:"),
      ).map((command) => command.setting),
    ).toEqual([
      "setHeading1",
      "setHeading2",
      "setHeading3",
      "setHeading4",
      "setHeading5",
      "setHeading6",
      "setParagraph",
    ]);
  });
});
