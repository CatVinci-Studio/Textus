import { readFileSync } from "node:fs";
import PERMISSIONS from "./permissions.json";
import { PERMISSION_LABELS } from "./permissions";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PLUGIN_CATEGORIES } from "./plugin-categories";

/**
 * The manifest JSON schema says what Rust's reading takes
 * (src-tauri/crates/plugins/src/manifest): the same permissions, menus, required
 * settings and categories, and a field for every one it reads.
 */

const ROOT = join(__dirname, "..", "..", "..", "..");
const source = (...path: string[]) => readFileSync(join(ROOT, ...path), "utf8");
const SCHEMA = JSON.parse(source("docs", "dev", "textus-plugin.schema.json"));
const READER = join("src-tauri", "crates", "plugins", "src", "manifest");
const READ_RS = source(READER, "read.rs");
const CONTRIBUTES_RS =
  source(READER, "contributes.rs") + source(READER, "parts.rs");
const KINDS_RS = source(READER, "kinds.rs");
const props = SCHEMA.properties;
const contributes = props.contributes.properties;

/** The names of one of kinds.rs's closed sets, in its order. */
function kind(name: string): string[] {
  const at = KINDS_RS.indexOf(`${name} {`);
  expect(at, name).toBeGreaterThan(-1);
  const body = KINDS_RS.slice(at, KINDS_RS.indexOf("}", at));
  return [...body.matchAll(/= "([^"]+)"/g)].map((m) => m[1]);
}

describe("textus-plugin.schema.json", () => {
  it("names the permissions Textus has, each with its words", () => {
    const plain: string[] = props.permissions.items.anyOf[0].enum;
    expect([...plain].sort()).toEqual([...PERMISSIONS.plain].sort());
    expect(Object.keys(PERMISSION_LABELS).sort()).toEqual(
      [...PERMISSIONS.plain].sort(),
    );
  });

  it("names the menus, the settings a plugin can need and the categories", () => {
    expect(contributes.menus.propertyNames.enum).toEqual(kind("MenuId"));
    expect(props.requires.items.properties.setting.enum).toEqual(
      kind("RequiredSetting"),
    );
    expect(props.category.enum).toEqual([...PLUGIN_CATEGORIES]);
  });

  it("has a field for every one the reading reads", () => {
    const top = [...READ_RS.matchAll(/\bm\.get\("(\w+)"\)/g)].map((m) => m[1]);
    expect(top.length).toBeGreaterThan(0);
    for (const field of new Set(top)) expect(props).toHaveProperty(field);
    const parts = [
      ...CONTRIBUTES_RS.matchAll(/\b(?:c\.get\(|each\(c, )"(\w+)"/g),
    ].map((m) => m[1]);
    expect(parts.length).toBeGreaterThan(0);
    for (const field of new Set(parts))
      expect(contributes).toHaveProperty(field);
  });
});
