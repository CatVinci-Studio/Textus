#!/usr/bin/env node
// The interface's design and style rules (docs/design/design-language.md,
// docs/dev/code-style.md), one table: each rule names the files it reads
// under src/, what it finds there, and its allow-list. An allow-list entry
// is "path", "folder/" or "path:what" (the name or value found), with why.
// A stylesheet line that must differ from the tokens says why with
// "design: allow" on it or the line above. Exits 1 with every problem.
// The source-text rules written as tests are in scripts/rules/.
// Guards: the design language's sizes, type roles, 4-point grid, field
// shapes, hover and layout reads. No recorded mistake; standing rules.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";

process.chdir(join(dirname(fileURLToPath(import.meta.url)), ".."));

const CSS = /\.css$/;
const SCRIPT = /(?<!\.test)\.tsx?$/;

/** The token rules a stylesheet declaration is held to. */
// Spacing on the 4-point grid; 1 and 2 for hairlines and nudges.
const onGrid = (n) => n <= 2 || n % 4 === 0;
// Radii a token doesn't name: none, a hairline's.
const RADII = new Set([0, 1]);
const TOKENS = [
  {
    name: "border-radius in px (use a --shape-* token)",
    test: (prop, value) =>
      /^border(-[a-z]+)*-radius$/.test(prop) &&
      !value.includes("var(") &&
      [...value.matchAll(/(\d*\.?\d+)px/g)].some(
        ([, n]) => !RADII.has(Number(n)),
      ),
  },
  {
    name: "box-shadow with a raw blur (use a --shadow-* token)",
    test: (prop, value) =>
      prop === "box-shadow" &&
      !value.startsWith("var(") &&
      value.split(/,(?![^(]*\))/).some((layer) => {
        const lengths = [
          ...layer.matchAll(/(-?\d*\.?\d+)px|(?<![\w.])0(?![\w.%])/g),
        ];
        const blur = lengths[2]?.[1];
        return blur !== undefined && Number(blur) > 0;
      }),
  },
  {
    name: "spacing off the 4-point scale",
    test: (prop, value) =>
      /^(padding|margin|gap|row-gap|column-gap)(-[a-z]+)*$/.test(prop) &&
      [...value.matchAll(/(?<![\w-])(\d*\.?\d+)px/g)].some(
        ([, n]) => !onGrid(Number(n)),
      ),
  },
];

/** A size constant in script: named as one, set to a plain number. */
const SIZE =
  /^(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*=\s*[1-9]\d*(?:\.\d+)?\s*;/;
const SIZE_NAME =
  /(WIDTH|HEIGHT|SIZE|MARGIN|GAP|EDGE|PADDING|_PX|INSET|SNAP|OUTER|NEAR)$/;
const SCALED = /scaledPx\(|chrome|[sS]cale\b|zoom|step\b/;

/** A field one types into, and selectors that name something else. */
const FIELD =
  /(input(?!\[type="(checkbox|radio|range|color)"\])|textarea|search|-field\b|-input\b|\.tx-input|query)/i;
const NOT_FIELD =
  /checkbox|radio|switch|button|chip|tag|segment|select(?!or)|toggle/i;

/** What a hover may paint, what undoes a paint, what a press tints with;
 *  the OS-drawn caption buttons, the document's own and danger press their
 *  own way. */
const PAINT =
  /^(background(-color|-image)?|color|border(-[a-z]+)?-color|box-shadow|text-decoration(-[a-z]+)?|text-underline-offset|outline(-color|-offset)?|fill|stroke|transition(-[a-z]+)?|--[a-z0-9-]+)$/;
const UNDONE = /^(none|transparent|inherit|initial|unset)$/;
const PRESSED =
  /^(var\(--ui-(pressed|pressed-row|primary-pressed)\)|none|transparent)$/;
const OWN_PRESS = /window-caption|document-view|\.danger/;
const underHover = (rule) => {
  for (let p = rule.parent; p; p = p.parent)
    if (p.type === "atrule" && /hover:\s*hover/.test(p.params)) return true;
  return false;
};

/** A read of the page's layout back. */
const READ =
  /\b(getBoundingClientRect|getClientRects|offset(?:Width|Height|Left|Top)|client(?:Width|Height)|getComputedStyle)\b/;

/**
 * The rules. `files`: which files under src/ (`roots` to narrow, `skip`
 * for folder names left out). `check(sources)` returns problems as
 * { file, what, message }: `file` and `what` are what the allow-list
 * matches. `stale`: an allow-list entry nothing matches fails too.
 */
const RULES = [
  {
    // design-language.md 5.6: a constant named as a size - WIDTH, HEIGHT,
    // GAP, MARGIN, EDGE... - is drawn at the interface's size wherever it
    // is used: through scaledPx(), or times a scale (chrome, zoom) on the
    // same line.
    name: "sizes",
    ok: "every size constant is drawn at the interface's size",
    files: { match: SCRIPT, skip: /^(i18n|dev|ios)$/ },
    allow: {
      "src/ui/controls/side-panel-width.ts:DOCUMENT_MIN_WIDTH":
        "interface px; callers pass the scale",
      "src/shell/frame/sidebar-width.ts:SIDEBAR_DEFAULT_WIDTH":
        "interface px, drawn times the scale",
      "src/shell/frame/sidebar-width.ts:SIDEBAR_MIN_WIDTH":
        "interface px, drawn times the scale",
      "src/panels/ai/chat/panel/agent-panel.tsx:AGENT_PANEL_DEFAULT_WIDTH":
        "interface px, drawn times the scale",
      "src/panels/ai/chat/panel/agent-panel.tsx:AGENT_PANEL_MIN_WIDTH":
        "interface px, drawn times the scale",
      "src/panels/ai/chat/panel/agent-panel.tsx:AGENT_PANEL_MAX_WIDTH":
        "interface px, drawn times the scale",
      "src/editor/tables/table-hover-view.ts:DEFAULT_CELL_MIN_WIDTH":
        "the document's table: the document's zoom",
      "src/panels/export/diagram-images.ts:MAX_WIDTH": "an exported picture",
      "src/panels/plugins/views/PluginWebview.tsx:MAX_CODE_BLOCK_HEIGHT":
        "a cap on a block in the document",
      "src/editor/drawn-caret-box.ts:CARET_PX":
        "the document's caret, in device pixels",
      "src/editor/images/image-plugin.ts:BADGE_HEIGHT_PX":
        "the picture's own pixels",
      "src/editor/lazy/estimate-height.ts:FIGURE_HEIGHT":
        "the document's content: its zoom",
      "src/editor/markdown/task-list-plugin.ts:CHECKBOX_HIT_WIDTH":
        "the document's content: its zoom",
      "src/panels/plugins/contributions/editor-scroll.ts:SCROLL_MARGIN":
        "the document's scrolling: its zoom",
      "src/editor/mermaid-plugin.ts:RESIZE_REDRAW_PX":
        "a threshold for redrawing, not a size drawn",
      "src/platform/utils/gesture.ts:DRAG_START_PX":
        "a pointer's slop, not a size drawn",
      "src/platform/utils/gesture.ts:TOUCH_SLOP_PX":
        "a finger's slop, not a size drawn",
      "src/panels/ai/paper/figure-check.ts:WIDTH":
        "a figure drawn to be checked, not shown",
      "src/panels/ai/revision/stream-follow-plugin.ts:NEAR":
        "the document's scrolling: its zoom",
      "src/editor/keys/drag-autoscroll-plugin.ts:EDGE":
        "the document's scrolling: its zoom",
      "src/editor/nav-history.ts:NEAR": "places in the document: its zoom",
      "src/platform/phone-layout.ts:PHONE_WIDTH":
        "the window's width, which picks the layout: grown only past Large",
    },
    check(sources) {
      const problems = [];
      for (const { file, lines } of sources)
        for (const [at, line] of lines.entries()) {
          const name = SIZE.exec(line)?.[1];
          if (!name || !SIZE_NAME.test(name)) continue;
          const use = new RegExp(`\\b${name}\\b`);
          // Exported: in its own file and wherever it is imported from there.
          const module = file.replace(/^.*\//, "").replace(/\.tsx?$/, "");
          const imports = (text) =>
            new RegExp(`\\b${name}\\b[\\s\\S]*from "[^"]*\\/${module}"`).test(
              text,
            );
          const where = /^\s*export/.test(line)
            ? sources.filter((o) => o.file === file || imports(o.text))
            : [{ file, lines }];
          for (const other of where)
            other.lines.forEach((text, j) => {
              if (other.file === file && j === at) return;
              if (!use.test(text) || SCALED.test(text)) return;
              if (/^\s*(\/\/|\*|import|[A-Z_]+,$)/.test(text)) return;
              problems.push({
                file,
                what: name,
                message: `${other.file}:${j + 1}: ${name} drawn unscaled - use scaledPx(${name})`,
              });
            });
        }
      return problems;
    },
  },
  {
    // The interface's text is the type scale's (ds-base.css --text-*), so a
    // panel, a dialog or Settings reads at the size the rest does. Sizes
    // relative to the text around them (em, %) are fine.
    name: "text sizes",
    ok: "the interface's text is the type scale's",
    files: { match: CSS },
    allow: {
      "src/shell/editor-column.css": "the document's text, at its zoom",
      "src/ui/theme/content-base.css": "the document's text",
      "src/shell/frame/app-shell.css:16px":
        "what a rem is on Linux, pinned: WebKitGTK grows its default with GNOME's text scaling",
      "src/ui/controls/Select.css":
        "an invisible native select: 16px keeps iOS from zooming",
      "src/ui/controls/hold-keyboard.css":
        "an unseen stand-in field: 16px keeps iOS from zooming",
      "src/shell/mobile/":
        "the phone's own type (its --text-* follow Dynamic Type)",
      "src/editor/diagram-zoom.css:1.2rem":
        "a glyph drawn to fit its fixed-size badge",
      "src/editor/diagram-zoom.css:1.5rem":
        "a glyph drawn to fit its fixed-size button",
    },
    check: (sources) =>
      sources.flatMap(({ file, lines }) =>
        lines.flatMap((line, at) => {
          const value = /font-size:\s*([^;]*\d(?:px|rem|pt)\b[^;]*);/
            .exec(line)?.[1]
            .trim();
          if (!value || /var\(--text-/.test(value)) return [];
          return [
            {
              file,
              what: value,
              message: `${file}:${at + 1}: font-size ${value} - use a --text-* size (ds-base.css)`,
            },
          ];
        }),
      ),
  },
  {
    // Radii and shadows from tokens, spacing on the 4-point scale.
    name: "design values",
    ok: "all on the tokens",
    files: { match: CSS },
    allow: {},
    check: (sources) =>
      sources.flatMap(({ file, lines }) =>
        lines.flatMap((line, i) => {
          const decl = line.match(/^\s*([a-z-]+)\s*:\s*(.+?);?\s*$/);
          if (!decl) return [];
          if (/design: allow/.test(line) || /design: allow/.test(lines[i - 1]))
            return [];
          const [, prop, value] = decl;
          return TOKENS.filter((rule) => rule.test(prop, value)).map(
            (rule) => ({
              file,
              message: `${file}:${i + 1}  ${rule.name}: ${line.trim()}`,
            }),
          );
        }),
      ),
  },
  {
    // design-language.md 6: a field one types into - a line or several, in
    // the app or a plugin page - is a rounded rectangle, not a capsule:
    // capsules are for buttons, selects, chips, tags, segments, switches.
    name: "field shapes",
    ok: "every text field is a rounded rectangle",
    files: { match: CSS, skip: /^mobile$/ },
    allow: {},
    check: (sources) =>
      sources.flatMap(({ file, text }) =>
        [
          ...text
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .matchAll(/([^{}]+)\{([^{}]*)\}/g),
        ]
          .filter(
            ([, selector, body]) =>
              body.includes("--shape-pill") &&
              FIELD.test(selector) &&
              !NOT_FIELD.test(selector),
          )
          .map(([, selector]) => ({
            file,
            message: `${file}: ${selector.trim().replace(/\s+/g, " ")} - a field is --shape-s, not a capsule`,
          })),
      ),
  },
  {
    // A touch leaves :hover on the last thing tapped, so a hover tint
    // belongs to devices that hover: a rule that only paints on :hover sits
    // under @media (any-hover: hover). Rules that reveal a control (opacity,
    // visibility), undo a tint, or group :hover with focus inside :is() are
    // left as they are; so is the phone's own CSS. A press tints with one
    // of the pressed tokens, so the app presses one way.
    name: "hover",
    ok: "every hover tint is for devices that hover, every press a token",
    files: { match: CSS, skip: /^mobile$/ },
    allow: {},
    check(sources) {
      const problems = [];
      for (const { file, text } of sources)
        postcss.parse(text).walkRules((rule) => {
          if (
            rule.selector.includes(":active") &&
            !OWN_PRESS.test(file + rule.selector)
          )
            for (const d of rule.nodes)
              if (
                d.type === "decl" &&
                /^background(-color)?$/.test(d.prop) &&
                !PRESSED.test(d.value.trim())
              )
                problems.push({
                  file,
                  message: `${file}:${d.source.start.line}: ${d.value} - a press tints with --ui-pressed, --ui-pressed-row or --ui-primary-pressed`,
                });
          if (!rule.selector.includes(":hover") || underHover(rule)) return;
          if (rule.parent.type === "rule") return;
          const decls = rule.nodes.filter((n) => n.type === "decl");
          if (!decls.length || !decls.every((d) => PAINT.test(d.prop))) return;
          const painted = decls.filter((d) => !d.prop.startsWith("transition"));
          if (painted.every((d) => UNDONE.test(d.value.trim()))) return;
          const own = rule.selectors.filter((s) => s.includes(":hover"));
          if (own.some((s) => /:(is|where|not)\([^)]*:hover/.test(s))) return;
          problems.push({
            file,
            message: `${file}:${rule.source.start.line}: ${own.join(", ")} - a hover tint goes under @media (any-hover: hover)`,
          });
        });
      return problems;
    },
  },
  {
    // design-language.md 5.7: the solver places the islands, their rows and
    // tabs, the clock moves them, and everything around them reads those
    // numbers (frame-store, tab-strips). Code there doesn't read the page's
    // layout back - a rect, an offset, a computed style - to patch it
    // afterwards; take it from the solve instead. The few reads that are
    // the engine's inputs are allowed, with why.
    name: "layout reads",
    ok: "the frame reads no layout back from the page",
    files: {
      match: SCRIPT,
      roots: [
        "src/ui/frame/",
        "src/ui/layout/",
        "src/ui/controls/tabs/",
        "src/shell/frame/",
        "src/shell/islands/",
        "src/shell/tabs/",
      ],
    },
    stale: true,
    allow: {
      "src/ui/frame/useIslandRoom.ts":
        "the room the area has: the solver's one input from the page",
      "src/ui/controls/tabs/tab-room.ts":
        "a tab's measures as its stylesheet draws them (a probe), and the row's width left after its own controls (+, the AI's buttons), which their stylesheet sizes",
      "src/ui/layout/row-insets.ts":
        "the window bar's own controls and the layout's radii, outside the frame",
      "src/shell/frame/WindowControls.tsx":
        "a menu's anchor: the button pressed",
      "src/shell/frame/rail-drag.ts":
        "the rail's groups, a list its stylesheet places, as an icon is carried and at the drag's end",
      "src/ui/frame/content-min.ts":
        "an island's narrowest content as its stylesheet draws it: the solver's least-width input",
      "src/ui/frame/carry.ts":
        "a view's column before and after a width change: two reads per motion, none per frame",
      "src/shell/tabs/drag-pill-look.ts":
        "a dragged tab's colours from the theme, not a place or a size",
    },
    check: (sources) =>
      sources.flatMap(({ file, lines }) =>
        lines.flatMap((line, i) =>
          /^\s*(\/\/|\*)/.test(line) || !READ.test(line)
            ? []
            : [{ file, message: `${file}:${i + 1}: ${line.trim()}` }],
        ),
      ),
  },
];

/** Every file under src/, its path with / whatever the platform. */
function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = `${dir}/${name}`;
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}
const all = [...walk("src")];
const read = new Map();
const source = (file) => {
  if (!read.has(file)) {
    const text = readFileSync(file, "utf8");
    read.set(file, { file, text, lines: text.split("\n") });
  }
  return read.get(file);
};

/** The allow-list entry that covers a problem: "path:what", "path", or a
 *  "folder/" it is in. */
const allowedBy = (allow, { file, what }) =>
  [`${file}:${what}`, file].find((key) => key in allow) ??
  Object.keys(allow).find((key) => key.endsWith("/") && file.startsWith(key));

let failed = false;
for (const rule of RULES) {
  const { match, skip, roots } = rule.files;
  const sources = all
    .filter(
      (file) =>
        match.test(file) &&
        (!roots || roots.some((root) => file.startsWith(root))) &&
        !(
          skip &&
          file
            .split("/")
            .slice(1, -1)
            .some((d) => skip.test(d))
        ),
    )
    .map(source);
  const used = new Set();
  const problems = rule.check(sources).filter((problem) => {
    const key = allowedBy(rule.allow, problem);
    if (key) used.add(key);
    return !key;
  });
  const stale = rule.stale
    ? Object.keys(rule.allow).filter((key) => !used.has(key))
    : [];
  if (!problems.length && !stale.length) continue;
  failed = true;
  console.error(`\n${rule.name}:`);
  for (const { message } of problems) console.error(`  ${message}`);
  for (const key of stale)
    console.error(
      `  ${key}: allowed in check-design.mjs, but nothing to allow`,
    );
}
if (failed) process.exit(1);
console.log(
  `Design rules hold: ${RULES.map((rule) => `${rule.name} (${rule.ok})`).join("; ")}.`,
);
