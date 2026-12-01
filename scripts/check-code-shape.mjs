#!/usr/bin/env node
// Checks the code shape rules: at most 500 lines per source file, at most 8
// hooks per component or custom hook, and no provider id compared outside
// its adapter.
// Files listed over a limit may shrink, not grow.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const MAX_LINES = 500;
const MAX_HOOKS = 8;

/** Over the line limit today: at most this many lines. */
const LINES_NOW = {};

/** Not held to the line limit: tables, not logic. */
const TABLES = [
  /^src\/i18n\/locales\//,
  /^src\/engine\/controls\/icons\.tsx$/,
  // Written by src-tauri/src/bindings.rs.
  /^src\/platform\/bindings\//,
];

function walk(dir, out = []) {
  for (const name of readdirSync(join(root, dir))) {
    const path = `${dir}/${name}`;
    if (name === "node_modules" || name === "target") continue;
    if (statSync(join(root, path)).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const isTest = (path) =>
  /\.(test|spec)\.tsx?$/.test(path) ||
  /(^|\/)tests?(\.rs|\/)/.test(path) ||
  /_tests\.rs$/.test(path) ||
  // The live evals are test code (#[cfg(test)]).
  path.includes("/live_eval/") ||
  path.startsWith("src/dev/");

const sources = [
  ...walk("src").filter((p) => /\.tsx?$/.test(p)),
  // Plain scripts put into a plugin's frames as text.
  ...walk("src/plugins/host/runtime").filter((p) => p.endsWith(".js")),
  ...walk("src-tauri/src").filter((p) => p.endsWith(".rs")),
  ...walk("src-tauri/crates").filter((p) => p.endsWith(".rs")),
].filter((p) => !isTest(p));

const problems = [];

// Lines.
for (const path of sources) {
  if (TABLES.some((re) => re.test(path))) continue;
  const lines = readFileSync(join(root, path), "utf8").split("\n").length - 1;
  const cap = LINES_NOW[path] ?? MAX_LINES;
  if (lines > cap)
    problems.push(
      `${path}: ${lines} lines, over ${cap} - split it by concern (docs/dev/code-style.md, "Code shape")`,
    );
}

// Hooks per component, and per custom hook (`useX`, in .ts files too).
const COMPONENT =
  /^(?:export )?(?:default )?(?:function ([A-Z]\w*|use[A-Z]\w*)|const ([A-Z]\w*|use[A-Z]\w*) = (?:memo\()?(?:function \w*)?)/gm;
const NEXT_DECLARATION =
  /^(?:export )?(?:function|const|let|interface|type|class) [a-z_]/gm;
const HOOK = /(?<![\w.])use[A-Z]\w*\s*(?:<(?:[^<>]|<[^<>]*>)*>)?\s*\(/g;
for (const path of sources.filter((p) => /\.tsx?$/.test(p))) {
  const text = readFileSync(join(root, path), "utf8");
  const starts = [...text.matchAll(COMPONENT)].map((m) => ({
    at: m.index,
    name: m[1] ?? m[2],
  }));
  starts.forEach(({ at, name }, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].at : text.length;
    NEXT_DECLARATION.lastIndex = at + 1;
    const next = NEXT_DECLARATION.exec(text);
    const body = text.slice(at, next && next.index < end ? next.index : end);
    // A custom hook's own name isn't one of its calls.
    const hooks = (body.match(HOOK)?.length ?? 0) - (/^use/.test(name) ? 1 : 0);
    if (hooks > MAX_HOOKS)
      problems.push(
        `${path}: ${name} calls ${hooks} hooks, over ${MAX_HOOKS} - move a concern into a hook of its own`,
      );
  });
}

// Provider ids compared in code. The ids are the catalog's; "custom" is
// the user's own endpoint, not a provider.
const catalog = readFileSync(join(root, "src-tauri/src/ai/catalog.rs"), "utf8");
const ids = [...catalog.matchAll(/^\s+id: "([a-z0-9-]+)"/gm)]
  .map((m) => m[1])
  .filter((id) => id !== "custom");
const alt = ids.map((id) => id.replace(/-/g, "\\-")).join("|");
const TS_COMPARE = new RegExp(
  `(?:===|!==)\\s*["'](?:${alt})["']|["'](?:${alt})["']\\s*(?:===|!==)|case\\s+["'](?:${alt})["']\\s*:`,
);
const RS_COMPARE = new RegExp(
  `(?:==|!=)\\s*"(?:${alt})"|"(?:${alt})"\\s*(?:=>|\\|)`,
);
// A provider's own adapter is where its differences are written down.
const ADAPTERS = [
  /^src-tauri\/crates\/aicompat\/src\/(providers|images)\//,
  /^src-tauri\/crates\/aicompat\/src\/capabilities/,
  /^src-tauri\/src\/ai\/catalog/,
];
for (const path of sources) {
  if (ADAPTERS.some((re) => re.test(path))) continue;
  const compare = path.endsWith(".rs") ? RS_COMPARE : TS_COMPARE;
  readFileSync(join(root, path), "utf8")
    .split("\n")
    .forEach((line, i) => {
      const code = line.trim();
      if (code.startsWith("//") || code.startsWith("*")) return;
      if (compare.test(code))
        problems.push(
          `${path}:${i + 1}: compares a provider id - make the difference data`,
        );
    });
}

// Listeners kept by hand (a Set added to, deleted from, looped over):
// createSubscribers in src/utils/store.ts does that. Registries that run
// once or guard each call are not listeners.
const LISTENER_SET = /new Set<\((?:[^()]|\([^()]*\))*\) => void>\(\)/;
const REGISTRIES = new Set([
  "src/utils/store.ts",
  "src/utils/memory-idle.ts",
  "src/storage/pending-writes.ts",
  "src/document/reload-tabs.ts",
  "src/editor/math/katex-loader.ts",
]);
for (const path of sources) {
  if (!/\.tsx?$/.test(path) || REGISTRIES.has(path)) continue;
  readFileSync(join(root, path), "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (LISTENER_SET.test(line))
        problems.push(
          `${path}:${i + 1}: listeners kept by hand - use createSubscribers`,
        );
    });
}

// A hook's dependencies are what it reads: a value read but not followed
// goes through useEffectEvent, a list rebuilt each render through useKeyed
// (src/utils/hooks/useKeyed.ts), never a silenced exhaustive-deps.
for (const path of sources) {
  if (!/\.tsx?$/.test(path)) continue;
  readFileSync(join(root, path), "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (/eslint-disable.*react-hooks\/exhaustive-deps/.test(line))
        problems.push(
          `${path}:${i + 1}: exhaustive-deps silenced - follow what the hook reads (useEffectEvent, useKeyed)`,
        );
    });
}

// An end-to-end test waits for what it means (settled, restedOn, a
// locator, expect.poll), never a fixed pause; a timer of the app's own (a
// hold, the undo grouping) is moved on by page.clock. The benches, perf
// runs and screenshot scripts keep the real time that is their input - a
// typist's pace, a window measured, a film held - said on the line above.
const PAUSE = /\.waitForTimeout\(/;
const OFF_SUITE = /^e2e\/(bench|perf|shots|frames)\//;
const REAL_TIME =
  /^\s*\/\/ (Tempo|Measured over|Filmed|The graph plugin's force layout)\b/;
for (const path of walk("e2e").filter((p) => /\.ts$/.test(p))) {
  const lines = readFileSync(join(root, path), "utf8").split("\n");
  lines.forEach((line, i) => {
    if (!PAUSE.test(line)) return;
    if (!OFF_SUITE.test(path))
      problems.push(
        `${path}:${i + 1}: a fixed pause - wait for what it means (settled, expect.poll), or move the app's timer on with page.clock`,
      );
    else if (
      !REAL_TIME.test(lines[i - 1] ?? "") &&
      !REAL_TIME.test(lines[i - 2] ?? "")
    )
      problems.push(
        `${path}:${i + 1}: a fixed pause - wait for what it means (settled), or say above which real time it is (Tempo:, Measured over:, Filmed:)`,
      );
  });
}

// A product timing (a hold, a rest, a wait) is in src/utils/timing.ts with
// why it is that long. Files that still define their own: the editor's and
// the zoom's move with their rebuilds (the list only shrinks); the rest are
// costs and rates, not timings.
const TIMINGS_ELSEWHERE = new Set([
  "src/app/islands/window-session.ts",
  "src/app/live-pinch.ts", // a frame's cost budget
  "src/app/useZoom.ts",
  "src/editor/blocks/block-handles-plugin.ts",
  "src/editor/click-below-end.ts",
  "src/editor/code/code-grammar.ts", // highlighting's cost budgets
  "src/editor/completion/completion-session.ts",
  "src/editor/diagram-zoom.ts",
  "src/editor/editor-listener.ts",
  "src/editor/embeds/note-embed-render.ts",
  "src/editor/hover/hover-card.ts",
  "src/editor/hover/link-hover-plugin.ts",
  "src/editor/keys/block-keys-plugin.ts",
  "src/editor/lazy/lazy-rules.ts",
  "src/editor/markdown/heading-id-plugin.ts",
  "src/editor/markdown/missing-links.ts",
  "src/editor/markdown/toc-plugin.ts",
  "src/editor/marks/enclosure.ts",
  "src/editor/mermaid-plugin.ts",
  "src/editor/modes/SourceEditor.tsx",
  "src/editor/pending-diagram.ts",
  "src/editor/review-focus.ts",
  "src/editor/widget-button.ts",
  "src/engine/controls/hold-keyboard.ts",
  "src/engine/controls/scroll-reveal.ts",
  "src/engine/drag/edge-scroll.ts", // a frame's length and a gap's cap
  "src/engine/motion/stream-reveal.ts",
]);
const TIMING = /^\s*(export )?const [A-Z_]+_MS\b/;
for (const path of sources) {
  if (!/\.tsx?$/.test(path) || path === "src/utils/timing.ts") continue;
  if (TIMINGS_ELSEWHERE.has(path)) continue;
  readFileSync(join(root, path), "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (TIMING.test(line))
        problems.push(
          `${path}:${i + 1}: a timing outside the table - put it in src/utils/timing.ts with why it is that long`,
        );
    });
}

// A double cast (`as unknown as`) is a type the compiler can't be told: a
// library's private field, a half-built value. Each says why in a comment
// starting "cast:" on its line or the few above. A test's partial fake goes
// through standIn (src/utils/stand-in.ts), which the app itself never uses.
const DOUBLE_CAST = /\bas unknown as\b/;
const STAND_IN = /from "[./]*\/?utils\/stand-in"|from "\.\/stand-in"/;
for (const path of [...walk("src"), ...walk("e2e")].filter((p) =>
  /\.tsx?$/.test(p),
)) {
  const lines = readFileSync(join(root, path), "utf8").split("\n");
  lines.forEach((line, i) => {
    if (
      DOUBLE_CAST.test(line) &&
      !lines.slice(Math.max(0, i - 4), i + 1).some((l) => /\/\/ cast:/.test(l))
    )
      problems.push(
        `${path}:${i + 1}: a double cast with no reason - type it (src/dev/dev-window.d.ts, standIn in a test), or say why after "// cast:" just above`,
      );
    if (
      STAND_IN.test(line) &&
      !isTest(path) &&
      path !== "src/test-setup.ts" &&
      !path.startsWith("e2e/")
    )
      problems.push(
        `${path}:${i + 1}: standIn is for tests - the app's own values have their real types`,
      );
  });
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(
  `code shape: ${sources.length} files within ${MAX_LINES} lines, components within ${MAX_HOOKS} hooks, no provider ids compared, listeners shared, hook dependencies whole, e2e pauses explained, double casts explained, timings in one table`,
);
