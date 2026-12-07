#!/usr/bin/env node
// Checks the code shape rules: at most 500 lines per source file, at most 8
// hooks per component or custom hook, and no provider id compared outside
// its adapter.
// Files listed over a limit may shrink, not grow.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const MAX_LINES = 500;
const MAX_HOOKS = 8;

/** Over the line limit today: at most this many lines. */
const LINES_NOW = {};

/** Not held to the line limit: tables, not logic. */
const TABLES = [
  /^src\/platform\/i18n\/locales\//,
  /^src\/ui\/controls\/icons\.tsx$/,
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
  path.startsWith("src/shell/dev/");

const sources = [
  ...walk("src").filter((p) => /\.tsx?$/.test(p)),
  // Plain scripts put into a plugin's frames as text.
  ...walk("src/panels/plugins/host/runtime").filter((p) => p.endsWith(".js")),
  ...walk("src-tauri/src").filter((p) => p.endsWith(".rs")),
  ...walk("src-tauri/crates").filter((p) => p.endsWith(".rs")),
].filter((p) => !isTest(p));

const problems = [];

/** Each setTimeout/setInterval in `text` whose delay is a number written
 *  there, 10 ms or more: [line, ms]. */
function literalDelays(path, text) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const found = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.arguments.length >= 2) {
      const callee = node.expression;
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : "";
      const delay = node.arguments[1];
      if (
        (name === "setTimeout" || name === "setInterval") &&
        ts.isNumericLiteral(delay) &&
        Number(delay.text) >= 10
      )
        found.push([
          file.getLineAndCharacterOfPosition(delay.getStart()).line + 1,
          Number(delay.text),
        ]);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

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

// Listeners kept by hand (a Set added to, deleted from, looped over; or a
// module's array of functions pushed to and spliced from):
// createSubscribers in src/platform/utils/store.ts does that. Registries that run
// once, guard each call or stop at the first that answers are not
// listeners.
const LISTENER_SET = /new Set<\((?:[^()]|\([^()]*\))*\) => void>\(\)/;
const LISTENER_ARRAY =
  /^(?:export )?(?:const|let) (\w+): \(\((?:[^()]|\([^()]*\))*\) => [^)]+\)\[\] = \[\];/;
const REGISTRIES = new Set([
  "src/platform/utils/store.ts",
  "src/platform/utils/memory-idle.ts",
  "src/platform/storage/pending-writes.ts",
  "src/editor/document/reload-tabs.ts",
  "src/editor/math/katex-loader.ts",
  // Back's closers, newest first, each asked until one closes something.
  "src/shell/mobile/back.ts",
]);
for (const path of sources) {
  if (!/\.tsx?$/.test(path) || REGISTRIES.has(path)) continue;
  const text = readFileSync(join(root, path), "utf8");
  text.split("\n").forEach((line, i) => {
    const list = LISTENER_ARRAY.exec(line)?.[1];
    if (LISTENER_SET.test(line) || (list && text.includes(`${list}.splice(`)))
      problems.push(
        `${path}:${i + 1}: listeners kept by hand - use createSubscribers`,
      );
  });
}

// A hook's dependencies are what it reads: a value read but not followed
// goes through useEffectEvent, a list rebuilt each render through useKeyed
// (src/platform/utils/hooks/useKeyed.ts), never a silenced exhaustive-deps.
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
// locator, expect.poll, the page's own __devAtRest), never a fixed pause,
// in Node (waitForTimeout) or in the page (a Promise around a setTimeout);
// a timer of the app's own (a hold, the undo grouping) is moved on by
// page.clock. The benches, perf runs, screenshot scripts and the real
// WebKit runner keep the real time that is their input - a typist's pace,
// a window measured, a film held - said on the line above. In the suite a
// pause is only an input (a slow network's Latency) or a library's timer
// that sends no event (Waits out), said so above.
const PAUSE =
  /\.waitForTimeout\(|new Promise\(\s*\(?(\w+)\)?\s*=>\s*setTimeout\(\s*\1\s*,/;
const OFF_SUITE = /^e2e\/(bench|perf|shots|frames|webkit)\//;
const REAL_TIME =
  /^\s*\/\/ (Tempo|Measured over|Filmed|The graph plugin's force layout)\b/;
const SUITE_INPUT = /^\s*\/\/ (Latency|Waits out):/;
const reasonAbove = (lines, i, re) =>
  [1, 2, 3].some((back) => re.test(lines[i - back] ?? ""));
for (const path of walk("e2e").filter((p) => /\.ts$/.test(p))) {
  const lines = readFileSync(join(root, path), "utf8").split("\n");
  lines.forEach((line, i) => {
    if (!PAUSE.test(line)) return;
    if (!OFF_SUITE.test(path)) {
      if (
        line.includes(".waitForTimeout(") ||
        !reasonAbove(lines, i, SUITE_INPUT)
      )
        problems.push(
          `${path}:${i + 1}: a fixed pause - wait for what it means (settled, expect.poll, __devAtRest), or move the app's timer on with page.clock`,
        );
    } else if (!reasonAbove(lines, i, REAL_TIME))
      problems.push(
        `${path}:${i + 1}: a fixed pause - wait for what it means (settled), or say above which real time it is (Tempo:, Measured over:, Filmed:)`,
      );
  });
}

// A product timing (a hold, a rest, a wait) is in src/platform/utils/timing.ts with
// why it is that long: a constant named for one (`_MS`, `WAIT`, `DELAY`,
// `TIMEOUT`), or a number written as a timer's delay (10 ms or more), in
// the app or a plugin page's runtime. Files that still define their own,
// at most this many: the editor's and the zoom's move with their rebuilds
// (the counts only shrink); the rest are costs and rates, not timings.
const TIMINGS_ELSEWHERE = {
  "src/shell/useZoom.ts": 2,
  "src/editor/click-below-end.ts": 1, // iOS's caret put back (quirk T11)
  "src/editor/code/code-grammar.ts": 2, // highlighting's cost budgets
  "src/editor/completion/completion-session.ts": 1,
  "src/editor/diagram-zoom.ts": 1,
  "src/editor/editor-listener.ts": 1,
  "src/editor/hover/hover-card.ts": 1,
  "src/editor/hover/link-hover-plugin.ts": 1,
  "src/editor/keys/block-keys-plugin.ts": 1,
  "src/editor/keys/ios-enter-before-block-plugin.ts": 1, // prosemirror-view's own (V1)
  "src/editor/markdown/heading-id-plugin.ts": 1,
  "src/editor/markdown/missing-links.ts": 1,
  "src/editor/markdown/toc-plugin.ts": 1,
  "src/editor/marks/enclosure.ts": 1,
  "src/editor/mermaid-plugin.ts": 4,
  "src/editor/modes/SourceEditor.tsx": 1,
  "src/editor/pending-diagram.ts": 1,
  "src/editor/review-focus.ts": 1,
  "src/editor/widget-button.ts": 1,
  "src/ui/controls/hold-keyboard.ts": 1,
  "src/ui/controls/scroll-reveal.ts": 1,
  "src/ui/drag/edge-scroll.ts": 2, // a frame's length and a gap's cap
  "src/ui/motion/stream-reveal.ts": 3,
  // A hidden frame draws no frames: its height is told by a timer too.
  "src/panels/plugins/host/runtime/webview-api.js": 1,
};
const TIMING =
  /^\s*(export )?(const|var|let) [A-Z_]*(_MS|WAIT|DELAY|TIMEOUT)\s*=\s*[\d_]/;
for (const path of sources) {
  if (!/\.(tsx?|js)$/.test(path) || path === "src/platform/utils/timing.ts")
    continue;
  const text = readFileSync(join(root, path), "utf8");
  const found = [
    ...text
      .split("\n")
      .flatMap((line, i) => (TIMING.test(line) ? [i + 1] : [])),
    ...literalDelays(path, text).map(([line]) => line),
  ];
  const allowed = TIMINGS_ELSEWHERE[path] ?? 0;
  if (found.length > allowed)
    problems.push(
      `${path}:${found.join(",")}: ${found.length} timings outside the table (at most ${allowed}) - put them in src/platform/utils/timing.ts with why they are that long`,
    );
}

// A double cast (`as unknown as`) is a type the compiler can't be told: a
// library's private field, a half-built value. Each says why in a comment
// starting "cast:" on its line or the few above. A test's partial fake goes
// through standIn (src/platform/utils/stand-in.ts), which the app itself never uses.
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
        `${path}:${i + 1}: a double cast with no reason - type it (src/shell/dev/dev-window.d.ts, standIn in a test), or say why after "// cast:" just above`,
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
