import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// An action of the app is written once: its name, title and keys in the
// command table (src/platform/commands/commands.json), what it does in the
// runner table (src/shell/commands/runners.ts), when it is there in the
// state table (src/ui/registry/menu/command-state.ts). The menu's and the
// keys' code read those; an action written out in either as well would be a
// second place to keep in step.
// Caught: the keys with no menu item (headings, F6, F11) were lists in the
// keys' code that the menu's table never saw.

/** Every source file under `dir` that isn't a test. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    // With "/" on Windows too, as the paths below are written.
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)
      ? [path.replaceAll("\\", "/")]
      : [];
  });
}

const read = (path: string) => readFileSync(path, "utf8");

describe("the menu's and the keys' code", () => {
  it("names no menu event outside the table that lists them", () => {
    // The families' events are the backend's (platform/menu-events.ts); the
    // chat window has no menu bridge and answers Select All itself.
    const allowed = [
      "src/platform/menu-events.ts",
      "src/panels/ai/chat/window/useChatWindowHandoff.ts",
    ];
    const named = sources("src").filter(
      (path) =>
        !allowed.includes(path) &&
        /["`]menu-(?!bar["`])[a-z-]+["`$]/.test(
          read(path).replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ""),
        ),
    );
    expect(named).toEqual([]);
  });

  it("write no action of their own: the bridge and the keys run commands by name", () => {
    for (const path of [
      "src/shell/menu/menu-bridge.ts",
      "src/shell/useGlobalShortcuts.ts",
      "src/shell/menu/app-menu-actions.ts",
    ]) {
      const text = read(path);
      // What a handler written here would reach for: an app event, the
      // editor in focus.
      expect(text, path).not.toMatch(/sendAppEvent|editInFocus/);
      expect(text, path).toMatch(/runAppCommand\(/);
    }
  });

  it("bind no key written in the keys' code: every one is the table's", () => {
    const text = read("src/shell/useGlobalShortcuts.ts").replace(
      /\/\/.*|\/\*[\s\S]*?\*\//g,
      "",
    );
    // A combo as the page reads one ("mod+t", "f6", "shift+f6").
    expect(text).not.toMatch(
      /["'`](?:(?:mod|ctrl|alt|shift)\+[^"'`]+|f\d+)["'`]/,
    );
  });

  it("keep what is left out, off or checked in the state table alone", () => {
    const model = read("src/ui/registry/menu/app-menu-model.ts");
    expect(model).not.toMatch(/const (LEFT_OUT|DISABLED)\b/);
    expect(model).not.toMatch(/function nativeMenuChecks/);
  });
});
