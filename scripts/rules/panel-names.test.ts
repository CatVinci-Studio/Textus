import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A panel is one registration (src/shell/frame/sidebar-tabs.tsx for the
// sidebar's, src/shell/tabs/page-panels.tsx for the tabs'); where it shows
// and how it opens are the window's, the same for all. A branch on one
// panel's name in the window's code would be that panel's own rule, kept
// outside its registration.
// Caught: `id === "search"` in App.tsx and the tab pages' chain of
// `page === "…"`.
const IDS = "tree|outline|search|plugins|settings|ai|create";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("the window's code", () => {
  it("branches on no panel's name", () => {
    const branch = new RegExp(
      `[!=]==?\\s*"(${IDS})"|"(${IDS})"\\s*[!=]==?|case "(${IDS})":`,
    );
    const named = sources("src/shell").filter((path) =>
      branch.test(
        readFileSync(path, "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ""),
      ),
    );
    expect(named).toEqual([]);
  });
});
