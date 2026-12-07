#!/usr/bin/env node
// Checks the engine-quirks register (docs/dev/engine-quirks.md) against the
// code: every file a row names, where it is handled or the test that checks
// it, is there; every symbol named beside a file (`file` (`symbol`)) is
// still in it; and no place is given by line number, which drifts as the
// file is edited.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const REGISTER = "docs/dev/engine-quirks.md";

/** Every file under the code's roots, by its name, for rows that give a
 *  bare name (a test, a Swift file). */
const byName = new Map();
function walk(dir) {
  for (const name of readdirSync(join(root, dir))) {
    if (["node_modules", "target", "gen", "build", ".gradle"].includes(name))
      continue;
    const path = `${dir}/${name}`;
    if (statSync(join(root, path)).isDirectory()) walk(path);
    else byName.set(name, [...(byName.get(name) ?? []), path]);
  }
}
for (const dir of ["src", "src-tauri", "e2e", "scripts"]) walk(dir);

const FILE = /^[\w./-]+\.(ts|tsx|js|mjs|css|rs|swift|kt|json)$/;

/** The files `ref` may be: itself, or every file of that name. */
function resolve(ref) {
  if (existsSync(join(root, ref))) return [ref];
  return ref.includes("/")
    ? (byName.get(basename(ref)) ?? []).filter((p) => p.endsWith(ref))
    : (byName.get(ref) ?? []);
}

const problems = [];
const lines = readFileSync(join(root, REGISTER), "utf8").split("\n");
lines.forEach((line, i) => {
  if (!/^\| [A-Z]\d+ /.test(line)) return;
  const row = line.split("|")[1].trim();
  const cells = line.split("|");
  // A file, then any number of (`symbol`) or `symbol` notes after it.
  let files = [];
  let inCheck = false;
  for (const m of `${cells[3]} | ${cells[4]}`.matchAll(/`([^`]+)`|( \| )/g)) {
    // The check's column names tests and commands, no symbols.
    if (m[2]) {
      inCheck = true;
      continue;
    }
    const ref = m[1];
    if (/:\d+$/.test(ref) || /^:\d+$/.test(ref)) {
      problems.push(
        `${REGISTER}:${i + 1} (${row}): \`${ref}\` - name the place by its symbol, not a line`,
      );
      continue;
    }
    if (FILE.test(ref)) {
      files = resolve(ref);
      if (!files.length)
        problems.push(`${REGISTER}:${i + 1} (${row}): ${ref} is not there`);
      continue;
    }
    const symbol = ref.replace(/^\[|\]$/g, "").replace(/\(\)$/, "");
    if (inCheck || !/^[\w$-]+$/.test(symbol) || !files.length) continue;
    if (
      !files.some((f) => readFileSync(join(root, f), "utf8").includes(symbol))
    )
      problems.push(
        `${REGISTER}:${i + 1} (${row}): \`${symbol}\` is no longer in ${files.join(", ")}`,
      );
  }
});

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("engine quirks: every place in the register is still there");
