import { readCss } from "../../shell/dev/read-css";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { WHEN_KEYS } from "./contributions/when";
import { WEBVIEW_THEME_VARS } from "./views/theme-vars";

/** What the plugin docs and Create mode's guide state as fact, held to the
 *  code: a wrong fact there becomes a plugin that silently does nothing. */
const read = (path: string) =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const DOCS = [
  "docs/dev/plugins/guide.md",
  "docs/dev/plugins/pages.md",
  "docs/dev/plugins/ui.md",
  "docs/dev/plugins/permissions.md",
  "docs/dev/plugins/testing.md",
  "docs/dev/plugins/publishing.md",
  "docs/dev/plugins/versions.md",
  "docs/dev/plugins/skill/SKILL.md",
  "docs/dev/textus.d.ts",
  "src-tauri/crates/ai/src/skills/plugin.md",
];

it("states the API version the runtime answers", () => {
  const version = /API_VERSION = "([\d.]+)"/.exec(
    read("src/panels/plugins/host/runtime/host-core.js"),
  )![1];
  expect(read("docs/dev/textus.d.ts")).toContain(
    `The Textus plugin API, ${version}:`,
  );
  expect(read("docs/dev/textus.d.ts")).toContain(
    `This API's version: "${version}"`,
  );
});

it("names only menu conditions Textus sets", () => {
  for (const doc of DOCS)
    for (const m of read(doc).matchAll(/`(\w+) [=!]= /g))
      expect(WHEN_KEYS, `${doc}: ${m[1]}`).toContain(m[1]);
});

it("names only style variables a plugin page is given", () => {
  // The theme's, and what the stylesheets a page shares with the window define.
  const given = new Set<string>(WEBVIEW_THEME_VARS);
  for (const css of [
    "src/ui/tokens/design-system.css",
    "src/ui/controls/components.css",
    "src/ui/controls/controls.css",
    "src/ui/controls/progress.css",
    "src/ui/controls/bubble.css",
    "src/ui/controls/icon-masks.css",
    "src/ui/motion/motion.css",
  ])
    for (const m of readCss(css).matchAll(/(--[a-z][\w-]*)\s*:/g))
      given.add(m[1]);
  // And what the page's runtime sets on its root from the view it is told.
  for (const m of read(
    "src/panels/plugins/host/runtime/webview-api.js",
  ).matchAll(/setProperty\("(--[a-z][\w-]*)"/g))
    given.add(m[1]);
  for (const doc of DOCS)
    for (const m of read(doc).matchAll(/`(--[a-z][\w-]*)`/g))
      expect(given.has(m[1]), `${doc}: ${m[1]}`).toBe(true);
});

it("gives every permission a row on the permissions page", () => {
  const names = (
    JSON.parse(read("src/panels/plugins/store/permissions.json")) as {
      plain: string[];
    }
  ).plain;
  const page = read("docs/dev/plugins/permissions.md");
  expect(names.length).toBeGreaterThan(5);
  for (const name of names) expect(page, name).toContain(`| \`${name}\``);
});

it("names only list icons the list view draws", () => {
  const view = read("src/panels/plugins/views/list-row-icon.tsx");
  const drawn = /const ICONS:[^\n]* = \{([^}]*)\}/.exec(view)![1];
  const named = /One of the app's icons \(([^)]*)\)/.exec(
    read("docs/dev/textus.d.ts").replace(/\s*\*\s*/g, " "),
  )![1];
  for (const [, icon] of named.matchAll(/"(\w+)"/g))
    expect(drawn, icon).toMatch(new RegExp(`\\b${icon}:`));
});

it("names only classes a plugin page's stylesheets draw", () => {
  const given = [
    "src/ui/tokens/design-system.css",
    "src/ui/controls/components.css",
    "src/ui/controls/controls.css",
    "src/ui/controls/pane.css",
    "src/ui/controls/progress.css",
    "src/ui/controls/bubble.css",
    "src/ui/controls/icon-masks.css",
    "src/panels/plugins/host/runtime/plugin-ui.css",
  ]
    .map(readCss)
    .join("\n");
  const frames = read("src/panels/plugins/host/frames.ts");
  for (const css of ["pane.css", "controls.css", "components.css"])
    expect(frames, css).toContain(`controls/${css}?inline`);
  for (const [name] of new Set(
    read("docs/dev/plugins/ui.md").match(/tx-[a-z][a-z-]*/g),
  ).entries())
    expect(given, name).toMatch(new RegExp(`\\.${name}(?![\\w-])`));
});

it("links only files that exist", () => {
  const root = new URL("../../../", import.meta.url);
  const plugins = new URL("docs/dev/plugins/", root);
  const docs = [
    new URL("docs/dev/plugin-api.md", root),
    ...readdirSync(plugins, { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".md"))
      .map((name) => new URL(name, plugins)),
  ];
  const broken = docs.flatMap((doc) =>
    [
      ...readFileSync(doc, "utf8")
        .replace(/```[\s\S]*?```|`[^`\n]*`/g, "")
        .matchAll(/\]\(([^)\s#]+)/g),
    ]
      .map((m) => m[1])
      .filter((to) => !/^[a-z]+:/.test(to) && !existsSync(new URL(to, doc)))
      .map((to) => `${doc.href.slice(root.href.length)}: ${to}`),
  );
  expect(broken).toEqual([]);
});

it("names only calls the API has", () => {
  // Every name textus.d.ts declares; each part of a `textus.<area>.<call>`
  // in the docs must be one. (`textus.save`, one part, is a command's id.)
  const declared = new Set(
    [
      ...read("docs/dev/textus.d.ts").matchAll(
        /^\s+(?:readonly )?(\w+)\??[(:<]/gm,
      ),
    ].map((m) => m[1]),
  );
  const unknown = DOCS.filter((d) => d.endsWith(".md")).flatMap((doc) =>
    [...read(doc).matchAll(/\btextus\.(?!d\.ts|md\b)((?:\w+\.)*\w+)/g)]
      .filter(
        (m) =>
          m[1].includes(".") &&
          m[1].split(".").some((part) => !declared.has(part)),
      )
      .map((m) => `${doc}: textus.${m[1]}`),
  );
  expect(unknown).toEqual([]);
});
