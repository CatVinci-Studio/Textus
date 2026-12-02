#!/usr/bin/env node
// Regenerates the TypeScript bindings from the Rust commands, and the e2e
// tests' backend fixtures from the backend, through the Rust tests that
// otherwise only check they are current.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const test of [
  "bindings::bindings_are_current",
  "generated_e2e_fixtures_are_current",
  "the_stand_ins_cases_are_read_as_recorded",
]) {
  const result = spawnSync("cargo", ["test", "--lib", test], {
    cwd: join(root, "src-tauri"),
    stdio: "inherit",
    env: { ...process.env, TEXTUS_WRITE_BINDINGS: "1" },
  });
  if (result.error) {
    console.error(`could not run cargo: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}
