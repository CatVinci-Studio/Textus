// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { builtinThemeCss } from "./builtin-base";
import { columnContainerFor } from "./column-container";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const root = document.documentElement;

afterEach(() => {
  columnContainerFor("theme", null);
  columnContainerFor("custom", null);
});

it("gives the column back its container for a theme saved from a built-in one", () => {
  // The Workshop restates a built-in theme with its type's `cqi`: such a
  // file, imported, still sizes its text by the column.
  const saved = builtinThemeCss("default", {
    tokens: read("../engine/tokens/base.css"),
    themes: `${read("./content-themes.css")}\n${read("./frame-themes.css")}`,
    contentBase: read("./content-base.css"),
  }).light;
  expect(saved).toContain("cqi");
  columnContainerFor("theme", saved);
  expect(root.hasAttribute("data-column-container")).toBe(true);
  // The user's CSS asks too; the theme gone, it still holds.
  columnContainerFor(
    "custom",
    "@container (min-width: 40em) { #write { padding: 0 } }",
  );
  columnContainerFor("theme", null);
  expect(root.hasAttribute("data-column-container")).toBe(true);
  columnContainerFor("custom", "#write { color: red }");
  expect(root.hasAttribute("data-column-container")).toBe(false);
});

it("leaves the column without one for a theme that measures nothing by it", () => {
  columnContainerFor("theme", "#write { max-width: 50em; font-size: 2rem }");
  expect(root.hasAttribute("data-column-container")).toBe(false);
});
