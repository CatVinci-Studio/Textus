import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The editor knows nothing of Textus AI or of the plugin system: both come
// to it through what it lets others add (extension-points.ts, block-types/,
// layers/) and draw on it through layers alone. Tests aside, a file under
// src/editor/ imports nothing from a layer above, not even a type, and
// names neither; a file above it makes no ProseMirror decoration of its
// own.
// Caught: the editor took its tab types from the plugin system and named
// "ai" and "plugin" in its own list of who changes a document.

const files = (dir: string, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files(path, out);
    else if (/\.(ts|tsx|css)$/.test(entry.name)) out.push(path);
  }
  return out;
};
const isTest = (path: string) =>
  /\.test\.tsx?$/.test(path) || /test-kit\.ts$/.test(path);

/** What names Textus AI: the words, and its names in code. */
const AI = /\bAI\b|\bAi[A-Z]|[a-z]Ai\b|"ai"|Quick Ask|panels\/ai\b/;
/** What names the plugin system in code. "plugin" alone is ProseMirror's
 *  word, and a field of the kept session. */
const PLUGINS =
  /panels\/plugins\b|[a-z]Plugin(?:Tab|Keep|Completion|Id|Api|Host)|\bplugin(?:Tab|Keep|Sources|Id|Api|Host)\b|PluginTabView|PluginLocation|"plugin"|\bcontributes\./;
const ABOVE = /from\s+"(?:\.\.\/)+(?:panels|shell)\//;

const found = (dir: string, what: RegExp, skip = isTest): string[] =>
  files(dir)
    .filter((path) => !skip(path))
    .flatMap((path) =>
      readFileSync(path, "utf8")
        .split("\n")
        .flatMap((line, i) =>
          what.test(line) ? [`${path}:${i + 1}: ${line.trim()}`] : [],
        ),
    );

describe("the editor on its own", () => {
  it("imports nothing from the panels or the shell", () => {
    expect(found("src/editor", ABOVE)).toEqual([]);
  });

  it("names Textus AI nowhere", () => {
    expect(found("src/editor", AI)).toEqual([]);
  });

  it("names the plugin system nowhere in its code", () => {
    expect(found("src/editor", PLUGINS)).toEqual([]);
  });

  it("alone makes decorations: the rest draw through layers", () => {
    const drawing =
      /import[^;]*\bDecoration(?:Set)?\b[^;]*from\s+"@milkdown\/kit\/prose\/view"/;
    const makers = [...files("src/panels"), ...files("src/shell")].filter(
      (path) => drawing.test(readFileSync(path, "utf8")),
    );
    expect(makers).toEqual([]);
  });
});
