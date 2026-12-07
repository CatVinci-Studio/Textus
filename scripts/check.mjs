// Everything CI checks, in the order that fails fastest. CI runs this
// same file.
//
//   npm run check            all of it
//   npm run check -- --web   without the Rust steps
import { spawnSync } from "node:child_process";

const web = [
  ["npx", "prettier", "--check", ".", "--ignore-unknown"],
  ["node", "scripts/check-layers.mjs"],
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
const steps = process.argv.includes("--web")
  ? web
  : [...web, ...rust.map((step) => [...step, { cwd: "src-tauri" }])];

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
