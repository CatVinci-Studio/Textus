#!/usr/bin/env node
// Whether a pull request gets CI's full suite, printed for $GITHUB_OUTPUT as
// `full=true|false`: it does when it bumps the app's version (the release
// workflow and the nightly run ask for it themselves). Every other pull
// request runs the same quick suite whatever it changed.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Whether the change moves the app's version: package.json's `version`. */
export function bumpsVersion(before, after) {
  try {
    const old = JSON.parse(before ?? "null")?.version;
    const now = JSON.parse(after ?? "null")?.version;
    return Boolean(old && now && old !== now);
  } catch {
    return false;
  }
}

function show(rev) {
  try {
    return execFileSync("git", ["show", `${rev}:package.json`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--base");
  const base = at === -1 ? "" : (process.argv[at + 1] ?? "");
  const full = Boolean(base) && bumpsVersion(show(base), show("HEAD"));
  console.log(`full=${full}`);
}
