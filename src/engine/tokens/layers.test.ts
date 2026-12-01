// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { LAYERS, layerOf, layerRoot } from "./layers";

it("puts the window's layers on <body> after the app, in their fixed order", () => {
  document.body.innerHTML = `<div id="root"></div>`;
  const toast = layerRoot("toast");
  const roots = [...document.body.children].slice(1);
  expect(roots.map((el) => (el as HTMLElement).dataset.layer)).toEqual([
    ...LAYERS,
  ]);
  expect(layerRoot("toast")).toBe(toast);
  const note = toast.appendChild(document.createElement("div"));
  expect(layerOf(note)).toBe("toast");
  // A dialog is over a menu, a tooltip over a dialog: by where they are.
  expect(
    layerRoot("menu").compareDocumentPosition(layerRoot("alert")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  // Emptied (a test's own body): made again, in order.
  document.body.innerHTML = "";
  expect(layerRoot("select").isConnected).toBe(true);
});

/** The z-index tokens the stylesheets use, by file. */
function zTokens(dir: string, into = new Map<string, string[]>()) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) zTokens(path, into);
    else if (name.endsWith(".css"))
      for (const m of readFileSync(path, "utf8").matchAll(
        /z-index:\s*([^;]+);/g,
      ))
        into.set(path, [...(into.get(path) ?? []), m[1].trim()]);
  }
  return into;
}

it("leaves no surface over the window picking a number of its own", () => {
  // Inside the app (its root isolated) a few tokens order what stacks
  // there, and a part may sit over its siblings by a small number; what is
  // over the window is in a layer, never on a ladder of its own.
  const overWindow = /--z-(menu|modal|alert|sheet|sheet-menu|select|edges)\b/;
  for (const [file, values] of zTokens("src"))
    for (const value of values) {
      expect(overWindow.test(value), `${file}: z-index ${value}`).toBe(false);
      for (const n of value.match(/\d+/g) ?? [])
        expect(Number(n), `${file}: z-index ${value}`).toBeLessThan(100);
    }
});
