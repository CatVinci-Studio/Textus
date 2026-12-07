#!/usr/bin/env node
// Brings a plugin that comes with the app (src-tauri/builtin-plugins/) up
// to date from a checkout of the plugins repository, as its package is
// built there: the plugin's own files without its market pictures, and the
// shared files libs.json gives it.
//
//   node scripts/vendor-builtin-plugin.mjs ../textus-plugins catvinci.backlinks
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [repo, id] = process.argv.slice(2);
if (!repo || !id) {
  console.error("usage: vendor-builtin-plugin.mjs <plugins checkout> <id>");
  process.exit(1);
}
const from = join(repo, "plugins", id);
if (!existsSync(join(from, "textus-plugin.json"))) {
  console.error(`No plugin ${id} in ${repo}.`);
  process.exit(1);
}
const to = join(root, "src-tauri", "builtin-plugins", id);
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
for (const name of readdirSync(from))
  if (name !== "screenshots")
    cpSync(join(from, name), join(to, name), { recursive: true });
const libs = JSON.parse(readFileSync(join(repo, "libs.json"), "utf8"));
for (const [target, lib] of Object.entries(libs)) {
  if (!target.startsWith(`${id}/`)) continue;
  if (!lib.startsWith("./"))
    throw new Error(`${target}: only the repository's own shared files.`);
  const file = join(to, target.slice(id.length + 1));
  mkdirSync(dirname(file), { recursive: true });
  cpSync(join(repo, lib), file);
}
const { version } = JSON.parse(
  readFileSync(join(to, "textus-plugin.json"), "utf8"),
);
console.log(`${id} ${version} in src-tauri/builtin-plugins/`);
