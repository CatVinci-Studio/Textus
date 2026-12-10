import { expect, test } from "vitest";
import { importsOf, verdict } from "./check-layers.mjs";

test("reads static, type-only, re-exported and dynamic imports", () => {
  const source = [
    'import { a } from "../ui/a";',
    'import type { B } from "../shell/b";',
    'export { c } from "./c";',
    'import "./side.css";',
    'const d = await import("../panels/ai/d");',
  ].join("\n");
  expect(importsOf(source)).toEqual([
    { to: "../ui/a", typeOnly: false },
    { to: "../shell/b", typeOnly: true },
    { to: "./c", typeOnly: false },
    { to: "./side.css", typeOnly: false },
    { to: "../panels/ai/d", typeOnly: false },
  ]);
});

test.each([
  ["editor/api.ts", "../ui/button", false, null],
  ["shell/App.tsx", "../editor/api", false, null],
  ["editor/api.ts", "../panels/ai/review", false, "a layer above"],
  ["editor/blocks/table.ts", "../../shell/commands", false, "a layer above"],
  ["panels/ai/index.ts", "../../shell/panels", true, null],
  ["panels/ai/index.ts", "../files/tree", false, null],
  ["panels/files/tree.ts", "../ai/chat", false, "a panel above"],
  ["shell/About.tsx", "../../package.json", false, null],
  ["panels/ai/index.ts", "./chat", false, null],
  ["ui/button.tsx", "@tauri-apps/api/core", false, "src/platform/ only"],
  ["platform/backend/files.ts", "@tauri-apps/api/core", false, null],
  ["ui/button.tsx", "../../old/src/x", false, "leaves src/"],
  ["main.tsx", "./shell/App", false, null],
  ["ui/button.tsx", "react", false, null],
])("%s imports %s (type only: %s)", (file, to, typeOnly, wrong) => {
  const got = verdict(file, to, typeOnly);
  if (wrong === null) expect(got).toBeNull();
  else expect(got).toContain(wrong);
});
