import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// A document's scroller has one writer, its scroll owner
// (ui/scroll/scroll-owner.ts): every other part asks it (`change`,
// `watch`, `goTo`, `moveTo`, `guard`). Two writers answering one change
// each with its own delta is what moved the page twice (a zoom and the
// pictures above it, a zoom and the pane's place restore, split view's
// follow and its put-back). This keeps any new direct write out of the
// code that holds or moves a document.
// Caught: the page moved twice on one zoom, in each of the three pairs
// above (1.4.10).

const SRC = join(import.meta.dirname, "../../src");

/** Where documents are scrolled. */
const DOCUMENT_CODE = [
  "editor",
  "shell",
  "panels/ai/revision",
  "panels/ai/margin",
  "panels/ai/writing",
  "panels/ai/chat/quick-ask",
  "panels/plugins/contributions",
  "ui/motion",
  "ui/zoom",
  "ui/frame",
  "ui/drag",
  "panels/files",
  "ui/controls",
  "ui/layout",
];

/** Scrollers in that code that are not a document's, and why. */
const NOT_A_DOCUMENT: Record<string, string> = {
  "ui/motion/copy.ts":
    "a motion copy (a lifted island), given its original's scroll",
  "shell/tabs/tab-menu-items.ts": "the tab bar, to the tab a menu picked",
  "panels/files/tree-reveal.ts": "the file tree, to the row revealed",
  "panels/files/useTreeData.ts": "the file tree's own place, given back",
  "ui/controls/quick-pick.tsx": "a pick list, to its chosen row",
  "ui/controls/tabs/useRevealTab.ts": "the tab bar, to the tab shown",
  "ui/controls/useFloatingList.ts": "a menu's list, to its active row",
  "ui/drag/edge-scroll.ts":
    "a list's or the tree's scroller near its edge; a document's page goes through its owner (scrollAlong)",
};

// An element's scrollIntoView() with no argument reads as a transaction's
// (ProseMirror's, which the owner answers), so it is told by its argument.
const WRITE =
  /\.scroll(Top|Left)?\s*(\+|-)?=[^=]|\.scrollTo\(|\.scrollBy\(|\.scrollIntoView\(\s*(\{|true|false)|\.scrollIntoViewIfNeeded\(/;

/** A write through a computed key: `el[key] += n` where the file names
 *  "scrollTop" as a key. */
function computedWrites(text: string): RegExp | null {
  const keys = [...text.matchAll(/(\w+)\s*=[^;\n]*"scrollTop"/g)].map(
    (m) => m[1],
  );
  return keys.length
    ? new RegExp(`\\[\\s*(${keys.join("|")})\\s*\\]\\s*(\\+|-)?=[^=]`)
    : null;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe("a document's scroll position", () => {
  it("is written only by its scroll owner", () => {
    const writers: string[] = [];
    for (const dir of DOCUMENT_CODE)
      for (const path of files(join(SRC, dir))) {
        const file = relative(SRC, path).replaceAll("\\", "/");
        if (file in NOT_A_DOCUMENT) continue;
        const text = readFileSync(path, "utf8");
        const computed = computedWrites(text);
        text.split("\n").forEach((line, i) => {
          // Sideways in a wide table is the table's own scroller.
          const direct = WRITE.test(line) && !/scrollLeft/.test(line);
          if (direct || computed?.test(line))
            writers.push(`${file}:${i + 1}: ${line.trim()}`);
        });
      }
    expect(writers).toEqual([]);
  });
});
