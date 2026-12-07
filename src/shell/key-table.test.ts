// @vitest-environment jsdom
//
// Every fixed keyboard shortcut in one table, with who answers it on each
// platform, checked against the places that claim keys: the menu table
// (src/platform/commands/commands.json, which the native bar and the page both
// read), the window's bindings in the key router (useGlobalShortcuts.ts,
// and the configurable defaults) and the editor's keymaps (a real editor,
// asked key by key).
//
// A Mac's native menu bar answers the menu's keys. Elsewhere (Windows,
// Linux, an iPad's keyboard) no native accelerator is built and the page's
// router runs the same items; an item the editor answers itself runs only
// for a key nothing on the page took.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { closeViews, openView } from "../editor/editor-view-kit";
import { defaultShortcuts } from "../platform/prefs/shortcut-defaults";
import { DEFAULT_SETTINGS } from "../platform/prefs/settings-table";
import {
  MENU_TABLE,
  isMenu,
  pageCombo,
  type MenuPlatform,
  type TableNode,
} from "../platform/commands/command-table";
import { menuKeys } from "../ui/registry/menu/menu-keys";
import { menuEventOf } from "../platform/menu-events";
import { windowBindings, type WindowKeyContext } from "./useGlobalShortcuts";

type Platform = "macos" | "windows" | "linux";
const TABLE_PLATFORM: Record<Platform, MenuPlatform> = {
  macos: "mac",
  windows: "windows",
  linux: "linux",
};

const PLATFORMS: Platform[] = ["macos", "windows", "linux"];

/** Who answers a key: a menu item (by id), the window's bindings, the
 *  editor, or the webview itself (the clipboard's keys). */
type Owner = `menu:${string}` | "window" | "editor" | "webview";

interface Key {
  /** What the key does, for the reader. */
  does: string;
  macos?: Owner;
  windows?: Owner;
  linux?: Owner;
}

const everywhere = (owner: Owner) => ({
  macos: owner,
  windows: owner,
  linux: owner,
});
/** A menu item's key: the native bar's on a Mac, the page's elsewhere. */
const menu = (id: string) => everywhere(`menu:${id}` as Owner);
/** The editor's on Windows and Linux, its item's for a key it left; on a
 *  Mac the menu item, which hands it to the editor in focus. */
const menuThenEditor = (id: string) => ({
  macos: `menu:${id}` as Owner,
  windows: "editor" as Owner,
  linux: "editor" as Owner,
});

/** Every fixed combo. The configurable ones are the settings' defaults. */
const KEYS: Record<string, Key> = {
  // File
  "mod+n": { does: "New File", ...menu("new-file") },
  // No menu item carries it: the window runs New File.
  "mod+t": { does: "New File", ...everywhere("window") },
  "mod+shift+n": { does: "New Window", ...menu("new-window") },
  "mod+o": { does: "Open…", ...menu("open-file") },
  "mod+s": { does: "Save", ...menu("save-file") },
  "mod+shift+s": { does: "Save As…", ...menu("save-file-as") },
  "mod+p": { does: "Export › PDF…", ...menu("export-pdf") },
  "mod+w": { does: "Close Tab", ...menu("close-tab") },
  "mod+shift+t": {
    does: "Reopen Closed Tab",
    ...menu("reopen-closed-tab"),
  },
  "mod+shift+w": {
    does: "Close Window",
    ...menu("close-window"),
  },
  "mod+,": { does: "Settings…", ...menu("settings") },
  "mod+alt+f": { does: "Replace…", ...menu("replace") },
  "mod+g": { does: "Find Next", ...menu("find-next") },
  // Windows quits with Alt+F4, the system's.
  "mod+q": { does: "Quit", macos: "menu:quit", linux: "menu:quit" },
  // Edit. On a Mac the app's own items, so the editor's history runs.
  "mod+z": { does: "Undo", ...menuThenEditor("undo") },
  "mod+shift+z": { does: "Redo", ...menuThenEditor("redo") },
  "mod+y": { does: "Redo", windows: "editor", linux: "editor" },
  "mod+a": {
    does: "Select All: a code block's code, then the document",
    ...menuThenEditor("select-all"),
  },
  "mod+x": { does: "Cut", ...everywhere("webview") },
  "mod+c": { does: "Copy", ...everywhere("webview") },
  "mod+v": { does: "Paste", ...everywhere("webview") },
  "mod+shift+v": {
    does: "Paste as Plain Text",
    ...menuThenEditor("paste-as-plain-text"),
  },
  // View
  "mod+=": { does: "Zoom In", ...menu("zoom-in") },
  "mod+-": { does: "Zoom Out", ...menu("zoom-out") },
  "mod+0": { does: "Actual Size", ...menu("zoom-reset") },
  // A Mac's full screen key is the system's own.
  f11: { does: "Full Screen", windows: "window", linux: "window" },
  // The window's own keys.
  f6: { does: "Next region", ...everywhere("window") },
  "shift+f6": { does: "Previous region", ...everywhere("window") },
  // The editor's.
  "mod+b": { does: "Bold", ...menuThenEditor("toggle-mark:bold") },
  "mod+i": { does: "Italic", ...menuThenEditor("toggle-mark:italic") },
  "mod+shift+h": {
    does: "Highlight",
    ...menuThenEditor("toggle-mark:highlight"),
  },
  "mod+k": { does: "Link", ...menuThenEditor("insert-link") },
  "ctrl+`": { does: "Inline Code", ...menuThenEditor("toggle-mark:code") },
  "ctrl+shift+`": {
    does: "Strikethrough",
    ...menuThenEditor("toggle-mark:strikethrough"),
  },
  "mod+enter": { does: "Leave the block", ...everywhere("editor") },
  "alt+arrowup": { does: "Move the block up", ...everywhere("editor") },
  "alt+arrowdown": { does: "Move the block down", ...everywhere("editor") },
  tab: { does: "Indent", ...everywhere("editor") },
  "shift+tab": { does: "Outdent", ...everywhere("editor") },
};

const context = (): WindowKeyContext => ({
  settings: DEFAULT_SETTINGS,
  tabs: [],
  activeTabId: "",
  setActiveTabId: () => {},
  actions: {} as WindowKeyContext["actions"],
  searchFiles: () => {},
  showSidebarTab: () => {},
});

/** What the window's bindings run for `combo` on `platform`: a menu item,
 *  the window's own, or nothing; `afterPage`, only for a key the page left. */
function windowTakes(
  platform: Platform,
  combo: string,
  afterPage = false,
): Owner | null {
  const press = {
    combo,
    event: new KeyboardEvent("keydown"),
    target: null,
  };
  const binding = windowBindings(
    context,
    TABLE_PLATFORM[platform],
    platform !== "macos",
  ).find((b) => !!b.afterPage === afterPage && b.test(press));
  if (!binding) return null;
  return binding.name?.startsWith("menu:") ? (binding.name as Owner) : "window";
}

const MAC_OWN = ["menu:undo", "menu:redo", "menu:select-all"];

/** A key as KEYS spells it: Ctrl, where the page reads it as `mod`. */
const spelled = (combo: string) =>
  ({ "mod+`": "ctrl+`", "mod+shift+`": "ctrl+shift+`" })[combo] ?? combo;

/** The menu's keys on `platform`, as the table spells them. */
const tableKeys = (platform: Platform) =>
  menuKeys(TABLE_PLATFORM[platform]).filter(
    (key) => !["mod++", "mod+shift++"].includes(key.combo),
  );

/** The configurable shortcuts, as they ship: the window's handler. */
function configurable(mac: boolean): Record<string, string> {
  return Object.fromEntries(
    Object.entries(defaultShortcuts(mac))
      .filter(([, combo]) => combo)
      .map(([action, combo]) => [combo, action]),
  );
}

/** Every window event the frontend's code names ("menu-…"). */
function frontendEvents(): Set<string> {
  const names = new Set<string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
        for (const m of readFileSync(path, "utf8").matchAll(
          /"(menu-[a-z-]+)"/g,
        ))
          names.add(m[1]);
    }
  };
  walk("src");
  return names;
}

// ---- The editor, asked key by key.

const CONTEXTS: [string, string, string][] = [
  ["a paragraph", "Some words here\n", "words"],
  ["a list item", "- one\n- two\n- three\n", "two"],
  ["a code block", "```js\nlet a = 1;\n```\n", "a = 1"],
];

const editorTakes = new Map<string, string[]>();
// Paste as Plain Text reads the clipboard, which jsdom has none of.
Object.defineProperty(navigator, "clipboard", {
  value: { readText: async () => "" },
  configurable: true,
});
afterAll(closeViews);

async function probeEditor() {
  if (editorTakes.size) return editorTakes;
  for (const [context, markdown, at] of CONTEXTS)
    for (const key of Object.keys(KEYS)) {
      const t = await openView(markdown, { enableCompletion: false });
      t.caretAt(at, 1);
      // Something to undo, and to redo: the history's keys do nothing
      // without.
      t.type("x");
      if (key === "mod+shift+z" || key === "mod+y") t.press("Mod+z");
      const press = key
        .split("+")
        .map((part) =>
          part === "mod"
            ? "Mod"
            : part.length === 1
              ? part
              : part[0].toUpperCase() + part.slice(1),
        )
        .join("+")
        .replace("Arrowup", "ArrowUp")
        .replace("Arrowdown", "ArrowDown");
      if (t.press(press))
        editorTakes.set(key, [...(editorTakes.get(key) ?? []), context]);
      await closeViews();
    }
  return editorTakes;
}

describe("the key table", () => {
  it.each(PLATFORMS)(
    "names every menu key on %s, answered as the table says",
    (platform) => {
      const keys = tableKeys(platform);
      expect(keys.find((key) => key.combo === "mod+shift+t")?.id).toBe(
        "reopen-closed-tab",
      );
      for (const key of keys) {
        const owner = KEYS[spelled(key.combo)]?.[platform];
        expect(owner, `${key.combo} (${key.id}) is in no row`).toBeDefined();
        if (owner !== `menu:${key.id}`)
          expect(key.editor && owner, key.combo).toBe("editor");
      }
      for (const [combo, row] of Object.entries(KEYS)) {
        const owner = row[platform];
        // A Mac's own Undo, Redo and Select All are its native bar's.
        if (owner?.startsWith("menu:") && !MAC_OWN.includes(owner))
          expect(
            keys.find((key) => spelled(key.combo) === combo)?.id,
            `${combo} on ${platform}`,
          ).toBe(owner.slice("menu:".length));
      }
    },
  );

  it.each(PLATFORMS)(
    "has the window's bindings take the keys the table gives them on %s",
    (platform) => {
      for (const [combo, row] of Object.entries(KEYS)) {
        const owner = row[platform];
        const read = platform === "macos" ? combo : pageCombo(combo, "linux");
        const page = windowTakes(platform, read);
        if (owner === "window") expect(page, combo).toBe("window");
        // The page runs a menu item only where no native bar does.
        else if (owner?.startsWith("menu:"))
          expect(page, combo).toBe(
            platform === "macos" || MAC_OWN.includes(owner) ? null : owner,
          );
        else expect(page, `${combo} on ${platform}`).toBeNull();
      }
    },
  );

  it.each(["windows", "linux"] as Platform[])(
    "runs on %s the item of an editor's key the page left",
    (platform) => {
      for (const key of tableKeys(platform).filter((k) => k.editor))
        expect(windowTakes(platform, key.combo, true), key.combo).toBe(
          `menu:${key.id}`,
        );
    },
  );

  it("sends every menu key to something that listens for it", () => {
    const events = frontendEvents();
    for (const platform of PLATFORMS)
      for (const key of menuKeys(TABLE_PLATFORM[platform])) {
        // The backend acts itself: quit, close and open windows.
        if (["quit", "close-window", "new-window"].includes(key.id)) continue;
        const [event] = menuEventOf(key.id);
        expect(events.has(event), `${key.combo}: ${event}`).toBe(true);
      }
  });

  it("builds no predefined Undo, Redo or Select All on a Mac, which would bypass the editor's history", () => {
    const edits = (nodes: readonly TableNode[]): unknown[] =>
      nodes.flatMap((node) =>
        typeof node !== "object" || "sep" in node || "section" in node
          ? []
          : isMenu(node)
            ? edits(node.items)
            : ["undo", "redo", "select-all"].includes(node.predefined ?? "")
              ? [node]
              : [],
      );
    const all = MENU_TABLE.bar.flatMap((m) => edits(m.items));
    expect(all).toHaveLength(3);
    for (const item of all) expect(item).toMatchObject({ macOwn: true });
  });

  it("has the configurable shortcuts on keys no fixed one has", () => {
    for (const mac of [true, false])
      for (const [key, action] of Object.entries(configurable(mac)))
        expect(KEYS[key], `${action} on ${key}`).toBeUndefined();
  });

  it("has the editor take exactly the keys the table gives it", async () => {
    const takes = await probeEditor();
    for (const [key, row] of Object.entries(KEYS)) {
      const editor = PLATFORMS.some((platform) => row[platform] === "editor");
      expect(takes.has(key), `${key} (${row.does})`).toBe(editor);
    }
  });

  it("has the window's bindings take no key the editor needs before it", async () => {
    const takes = await probeEditor();
    for (const platform of PLATFORMS)
      for (const key of takes.keys()) {
        expect(windowTakes(platform, key), `${key} on ${platform}`).toBeNull();
        expect(
          Object.keys(configurable(platform === "macos")),
          `${key} on ${platform}`,
        ).not.toContain(key);
      }
  });
});
