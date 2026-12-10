import { describe, expect, it } from "vitest";
import en from "../../i18n/locales/en";
import { DEFAULT_SHORTCUTS } from "../shortcut-defaults";
import { DEFAULT_IMAGE_SUBFOLDER } from "../image-folder";
import {
  DEFAULT_SETTINGS,
  PAGE_GROUPS,
  SETTING_ENTRIES,
  SETTINGS_TABLE,
} from ".";
import { normaliseSettings } from "../settings-normalise";
import BEFORE from "./settings-1.4.11.json";

describe("the settings table", () => {
  it("has every setting 1.4.11 had, with the default it had", () => {
    const before: Record<string, unknown> = {
      ...BEFORE,
      shortcuts: DEFAULT_SHORTCUTS,
      imageFolder: DEFAULT_IMAGE_SUBFOLDER,
    };
    const now: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const [key, was] of Object.entries(before)) {
      expect(Object.keys(now), key).toContain(key);
      expect(now[key], key).toEqual(was);
    }
  });

  it("reads 1.4.11's settings back as they were saved", () => {
    const saved: Record<string, unknown> = {
      ...BEFORE,
      shortcuts: DEFAULT_SHORTCUTS,
      imageFolder: DEFAULT_IMAGE_SUBFOLDER,
      // Chosen, so the first-run guess of a language stays out of it.
      language: "fr",
    };
    const read: Record<string, unknown> = { ...normaliseSettings(saved) };
    for (const [key, was] of Object.entries(saved))
      expect(read[key], key).toEqual(was);
  });

  it("lists each key once", () => {
    const keys = SETTING_ENTRIES.map((entry) => entry.key);
    expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
  });

  it("puts each row in a group its page has", () => {
    for (const { row } of SETTINGS_TABLE) {
      if (!row) continue;
      const groups = (id: string) => (PAGE_GROUPS[id] ?? []).map((g) => g.id);
      expect(groups(row.page), row.page).toContain(row.group);
      if (row.common) expect(groups("common")).toContain(row.common);
    }
  });

  it("names only strings the UI has", () => {
    const strings = en as Record<string, unknown>;
    const named = [
      ...SETTINGS_TABLE.flatMap(({ row }) =>
        row
          ? [
              row.title,
              row.help,
              row.hint,
              ...(row.choices ?? []).map((c) => c.label),
            ]
          : [],
      ),
      ...Object.values(PAGE_GROUPS).flatMap((groups) =>
        groups.map((group) => group.title),
      ),
    ].filter((key): key is NonNullable<typeof key> => key !== undefined);
    expect(named.filter((key) => typeof strings[key] !== "string")).toEqual([]);
  });

  it("gives a switch or a list its words, and a list its default", () => {
    for (const { key, default: fallback, oneOf, row } of SETTINGS_TABLE) {
      if (row && !row.custom) expect(row.title, key).toBeDefined();
      for (const c of row?.choices ?? [])
        expect(c.label ?? c.text, key).toBeDefined();
      if (oneOf) expect(oneOf, key).toContain(fallback);
    }
  });
});
