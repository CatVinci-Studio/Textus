// Everything CI checks, in the order that fails fastest. CI runs this
// same file.
//
//   npm run check             all of it
//   npm run check -- --web    without the Rust steps
//   npm run check -- --rust   the Rust steps alone (another system's run)
import { spawnSync } from "node:child_process";

const web = [
  ["npx", "prettier", "--check", ".", "--ignore-unknown"],
  ["node", "scripts/check-layers.mjs"],
  ["node", "scripts/check-code-shape.mjs"],
  ["node", "scripts/check-design.mjs"],
  ["node", "scripts/check-quirks.mjs"],
  ["node", "scripts/check-cycles.mjs"],
  ["node", "scripts/check-duplicates.mjs"],
  ["npx", "knip", "--no-progress"],
  ["node", "scripts/check-links.mjs"],
  ["node", "scripts/check-readmes.mjs"],
  ["node", "scripts/check-versions.mjs"],
  ["node", "scripts/check-nsis-template.mjs"],
  ["node", "scripts/updater-manifest.mjs", "check"],
  ["npx", "tsc", "--noEmit"],
  ["npx", "tsc", "-p", "tsconfig.node.json", "--noEmit"],
  ["npx", "eslint", ".", "--max-warnings", "0"],
  ["npx", "vitest", "run"],
  ["npx", "vite", "build"],
];
const rust = [
  ["cargo", "fmt", "--all", "--check"],
  ["cargo", "clippy", "--workspace", "--all-targets", "--", "-D", "warnings"],
  ["cargo", "test", "--workspace"],
];
const inRust = rust.map((step) => [...step, { cwd: "src-tauri" }]);
// The crate embeds dist/: the build comes before it.
const steps = process.argv.includes("--web")
  ? web
  : process.argv.includes("--rust")
    ? [web.at(-1), ...inRust]
    : [...web, ...inRust];

for (const step of steps) {
  const options = typeof step.at(-1) === "object" ? step.pop() : {};
  console.log(`\n> ${step.join(" ")}`);
  const { status } = spawnSync(step[0], step.slice(1), {
    stdio: "inherit",
    shell: process.platform === "win32",
    ...options,
  });
  if (status !== 0) process.exit(status ?? 1);
}
