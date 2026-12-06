#!/usr/bin/env node
// `npm run check`: what CI's check-static and unit jobs run, one step after
// another (never two heavy ones at once), plus the Rust checks when
// src-tauri/ changed since origin/main. Each step's output is kept quiet and
// shown only when it fails. The last line is `CHECK: ok` or `CHECK: failed`.
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const native = join(root, "src-tauri");
const win = process.platform === "win32";

/** Paths changed against origin/main: committed, staged or not. */
function changed() {
  const git = (...args) => {
    try {
      return execFileSync("git", args, { cwd: root, encoding: "utf8" })
        .split("\n")
        .filter(Boolean);
    } catch {
      return [];
    }
  };
  const base = git("merge-base", "HEAD", "origin/main")[0];
  return [
    ...(base ? git("diff", "--name-only", base, "HEAD") : []),
    ...git("diff", "--name-only", "HEAD"),
    ...git("ls-files", "--others", "--exclude-standard"),
  ];
}

/** Runs a step; on failure prints its output's tail and stops. `bad`
 *  fails a step whose output matches even when it exits 0. */
function step(name, command, args, { cwd = root, bad } = {}) {
  const started = Date.now();
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    shell: win,
  });
  const out = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  const failed = result.status !== 0 || result.error || bad?.test(out);
  const took = ((Date.now() - started) / 1000).toFixed(0);
  if (!failed) {
    console.log(`ok   ${name} (${took} s)`);
    return;
  }
  console.log(`FAIL ${name} (${took} s)\n`);
  console.log(out.split("\n").slice(-60).join("\n"));
  if (result.error) console.log(result.error.message);
  console.log("CHECK: failed");
  process.exit(1);
}

const cssError = /css-syntax-error/;
step("typecheck", "npm", ["run", "-s", "typecheck"]);
step("lint", "npx", ["eslint", ".", "--max-warnings", "0"]);
step("format", "npx", ["prettier", "--check", ".", "--ignore-unknown"]);
step("repo rules", "npm", ["run", "-s", "check:repo"]);
step("build", "npx", ["vite", "build"], { bad: cssError });
step(
  "playground build",
  "npx",
  ["vite", "build", "--config", "vite.playground.config.ts"],
  { bad: cssError },
);
step("unit tests", "npx", ["vitest", "run"], { bad: /Unhandled Errors/ });

// Rust: when it changed, or the interface's words did (the AI's prompt
// names Settings pages, src-tauri/src/ai/agent/prompt.rs).
const paths = changed();
const rust = paths.filter((p) => p.startsWith("src-tauri/"));
const words = paths.some((p) => p.startsWith("src/i18n/locales/"));
if (rust.length) {
  step("rustfmt", "cargo", ["fmt", "--all", "--", "--check"], { cwd: native });
  step(
    "clippy",
    "cargo",
    ["clippy", "--workspace", "--all-targets", "--", "-D", "warnings"],
    { cwd: native },
  );
}
// The tests of the touched top-level modules (src-tauri/src/<module>/…),
// or all of them when a file outside a module changed (lib.rs, Cargo.toml).
const modules = new Set();
let all = false;
for (const p of rust) {
  const m = /^src-tauri\/src\/([a-z0-9_]+)\//.exec(p);
  if (m) modules.add(`${m[1]}::`);
  else if (/\.(rs|toml)$/.test(p)) all = true;
}
if (words) modules.add("ai::agent");
if (all) step("rust tests", "cargo", ["test", "--workspace"], { cwd: native });
else if (modules.size)
  step(
    `rust tests (${[...modules].join(", ")})`,
    "cargo",
    ["test", "--lib", "--", ...modules],
    { cwd: native },
  );

console.log("CHECK: ok");
