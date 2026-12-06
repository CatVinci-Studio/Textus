import { describe, expect, it } from "vitest";
import { comboKeys, shortcutMatches } from "./shortcut-search";

describe("shortcut search", () => {
  it("reads a combination however it is written", () => {
    expect(comboKeys("mod+shift+k")).toEqual(["mod", "shift", "k"]);
    expect(comboKeys("⌘⇧K")).toEqual(["mod", "shift", "k"]);
    expect(comboKeys("Ctrl Shift k")).toEqual(["mod", "shift", "k"]);
    expect(comboKeys("Option+1")).toEqual(["alt", "1"]);
  });

  it("finds a shortcut by its name, folded", () => {
    expect(shortcutMatches("palette", "Command Palette", ["mod+k"])).toBe(true);
    expect(shortcutMatches("zen", "Command Palette", ["mod+k"])).toBe(false);
  });

  it("finds it by its key, typed as ⌘K or ctrl k", () => {
    expect(shortcutMatches("⌘K", "Command Palette", ["mod+k"])).toBe(true);
    expect(shortcutMatches("ctrl k", "Command Palette", ["mod+k"])).toBe(true);
    expect(shortcutMatches("cmd+shift+k", "Command Palette", ["mod+k"])).toBe(
      false,
    );
    expect(shortcutMatches("⌘⇧E", "Split view", ["mod+shift+e"])).toBe(true);
    // A whole combination is exact; one key alone finds every use of it.
    expect(shortcutMatches("⌘K", "Quick Ask", ["mod+shift+k"])).toBe(false);
    expect(shortcutMatches("k", "Quick Ask", ["mod+shift+k"])).toBe(true);
  });

  it("an empty query finds everything; a shortcut with no key is found by name only", () => {
    expect(shortcutMatches("  ", "Anything", [])).toBe(true);
    expect(shortcutMatches("k", "Zen mode", [])).toBe(false);
    expect(shortcutMatches("zen", "Zen mode", [])).toBe(true);
  });
});
