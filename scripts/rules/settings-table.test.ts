import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A setting's row is its line of the settings table
// (src/platform/prefs/settings-table), drawn by TablePage: a row written out
// in a page as well would be a second place to keep in step with it.
// Caught: a setting shown on Common was written out twice, its default and
// its check in two more files.
const PAGES = "src/panels/settings/pages";

describe("the Settings pages", () => {
  it("write no setting's row by hand: only TablePage reads and writes one", () => {
    const byHand: string[] = [];
    for (const name of readdirSync(PAGES)) {
      if (!name.endsWith(".tsx") || name.includes(".test.")) continue;
      if (name === "TablePage.tsx") continue;
      const text = readFileSync(join(PAGES, name), "utf8");
      // A setting written from a literal, or a control bound to one.
      if (/setSettings\(\s*\{|(?:checked|value)=\{settings\.\w+\}/.test(text))
        byHand.push(name);
    }
    expect(byHand).toEqual([]);
  });
});
