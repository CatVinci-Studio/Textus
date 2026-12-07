// Brings files back from old/src (1.4.11) to their layer in src/, keeping
// git history and rewriting the relative imports. Temporary: deleted with
// old/ when 1.5 is whole (docs/dev/moves.md).
//
//   node scripts/from-old.mjs closure [--tests] [--skip <regex>] <old path>...
//       what the entries reach that is still in old/, one path per line
//   node scripts/from-old.mjs move <file with a list | old path>...
//       moves them and rewrites imports; names what still points into old/
//   node scripts/from-old.mjs layers <old path>...
//       the layer rule each would break at its new place
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verdict } from "./check-layers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OLD = path.join(ROOT, "old/src");
const NEW = path.join(ROOT, "src");

// Old top-level folder -> its place in the five layers.
const MAP = {
  utils: "platform/utils",
  i18n: "platform/i18n",
  storage: "platform/storage",
  prefs: "platform/prefs",
  platform: "platform",
  lazy: "platform/lazy",
  dev: "platform/dev",
  engine: "ui",
  theme: "ui/theme",
  editor: "editor",
  document: "editor/document",
  clipboard: "editor/clipboard-note",
  registry: "shell/registry",
  app: "shell",
  "document-view": "shell/document-view",
  onboarding: "shell/onboarding",
  mobile: "shell/mobile",
  help: "shell/help",
  playground: "shell/playground",
  ai: "panels/ai",
  files: "panels/files",
  settings: "panels/settings",
  plugins: "panels/plugins",
  export: "panels/export",
};
const BACK = Object.entries(MAP).sort((a, b) => b[1].length - a[1].length);

/** Where an old path lives in src/. */
function place(old) {
  const [top, ...rest] = old.split("/");
  if (rest.length === 0) return old;
  if (!MAP[top]) throw new Error(`no layer for ${old}`);
  return [MAP[top], ...rest].join("/");
}
/** The old path of a file in src/. */
function unplace(now) {
  for (const [top, to] of BACK) {
    if (now.startsWith(`${to}/`)) return `${top}/${now.slice(to.length + 1)}`;
  }
  return now;
}
const moved = (old) => !fs.existsSync(path.join(OLD, old));
const actual = (old) =>
  moved(old) ? path.join(NEW, place(old)) : path.join(OLD, old);

const EXTS = [
  "",
  ".ts",
  ".tsx",
  ".mjs",
  ".css",
  ".json",
  "/index.ts",
  "/index.tsx",
];
const isFile = (p) => fs.existsSync(p) && fs.statSync(p).isFile();

const SPEC =
  /((?:\bimport|\bexport)\s+(?:type\s+)?(?:[^"'`;()]*?\sfrom\s+)?|\bimport\(\s*|\bvi\.(?:mock|doMock|unmock|importActual|importMock)(?:<[^>]*>)?\(\s*|@import\s+(?:url\(\s*)?|new URL\(\s*)(["'])(\.[^"'\n]*)\2/g;

/** The relative specifiers of a file: where each is, and the old path it
 *  names (null when nothing is there). */
function specs(old) {
  const file = actual(old);
  if (!/\.(tsx?|mjs|css)$/.test(file)) return [];
  const source = fs.readFileSync(file, "utf8");
  const found = [];
  for (const m of source.matchAll(SPEC)) {
    const [bare, query = ""] = m[3].split(/(?=[?#])/);
    // The specifier is relative to where the file is now.
    const here = path.dirname(moved(old) ? place(old) : old);
    const name = path.normalize(path.join(here, bare));
    const named = moved(old) ? unplace(name) : name;
    let target = null;
    // Outside src/ (docs/, the package): not ours to move.
    for (const ext of named.startsWith("..") ? [] : EXTS) {
      if (isFile(actual(named + ext))) {
        target = named + ext;
        break;
      }
    }
    found.push({
      at: m.index + m[1].length + 1,
      spec: m[3],
      bare,
      query,
      target,
      typeOnly: /^(import|export)\s+type\s/.test(m[1]),
    });
  }
  return found;
}

function closure(entries, { tests, skip }) {
  const seen = new Set();
  const stack = [...entries];
  while (stack.length > 0) {
    const old = stack.pop();
    if (seen.has(old) || (skip && skip.test(old))) continue;
    seen.add(old);
    if (tests) {
      for (const ext of [".test.ts", ".test.tsx"]) {
        const test = old.replace(/\.tsx?$/, ext);
        if (test !== old && !/\.test\./.test(old) && isFile(actual(test))) {
          stack.push(test);
        }
      }
    }
    for (const { target, spec } of specs(old)) {
      if (target) stack.push(target);
      else console.error(`unresolved: ${old}: ${spec}`);
    }
  }
  return [...seen].filter((old) => !moved(old)).sort();
}

function move(list) {
  const batch = new Set(list);
  const after = (old) =>
    batch.has(old) || moved(old) ? path.join(NEW, place(old)) : null;
  // Read every specifier before anything moves.
  const plan = list.map((old) => ({ old, specs: specs(old) }));
  for (const { old } of plan) {
    const to = path.join(NEW, place(old));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    execFileSync("git", ["mv", path.join(OLD, old), to], { cwd: ROOT });
  }
  const left = [];
  for (const { old, specs: found } of plan) {
    const file = path.join(NEW, place(old));
    let source = fs.readFileSync(file, "utf8");
    for (const s of found.reverse()) {
      const to = s.target && after(s.target);
      if (!to) {
        left.push(`${place(old)}: ${s.spec}${s.target ? "" : " (not found)"}`);
        continue;
      }
      let next = path.relative(path.dirname(file), to);
      if (!next.startsWith(".")) next = `./${next}`;
      // Keep the way it was written: with or without extension or /index.
      const named = s.target.slice(
        0,
        s.target.length -
          EXTS.find(
            (ext) =>
              s.target.endsWith(ext) &&
              path.normalize(s.bare).split("/").at(-1) ===
                s.target
                  .slice(0, s.target.length - ext.length)
                  .split("/")
                  .at(-1),
          ).length,
      );
      next = next.slice(0, next.length - (s.target.length - named.length));
      next = next.split(path.sep).join("/") + s.query;
      source =
        source.slice(0, s.at) + next + source.slice(s.at + s.spec.length);
    }
    fs.writeFileSync(file, source);
  }
  console.log(`moved ${list.length}`);
  if (left.length > 0) {
    console.log(`still pointing into old/ or at nothing:\n${left.join("\n")}`);
  }
}

function layers(list) {
  for (const old of list) {
    for (const s of specs(old)) {
      if (!s.target) continue;
      const from = place(old);
      const to = path.relative(path.dirname(from), place(s.target));
      const wrong = verdict(
        from,
        to.startsWith(".") ? to : `./${to}`,
        s.typeOnly,
      );
      if (wrong) console.log(`${old} -> ${s.target}: ${wrong}`);
    }
  }
}

const readList = (args) =>
  args.flatMap((arg) =>
    isFile(arg) && !arg.startsWith("old/")
      ? fs.readFileSync(arg, "utf8").split("\n").filter(Boolean)
      : [arg],
  );

const [command, ...args] = process.argv.slice(2);
if (command === "closure") {
  const tests = args.includes("--tests");
  const at = args.indexOf("--skip");
  const skip = at >= 0 ? new RegExp(args[at + 1]) : null;
  const entries = args.filter(
    (arg, i) => !arg.startsWith("--") && (at < 0 || i !== at + 1),
  );
  console.log(closure(readList(entries), { tests, skip }).join("\n"));
} else if (command === "move") {
  move(readList(args));
} else if (command === "layers") {
  layers(readList(args));
} else {
  console.error("closure | move | layers");
  process.exit(1);
}
