import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The Rust libraries (src-tauri/crates/) hold no Tauri, their own
// dependencies' included, so each builds and tests without the app. Read
// from Cargo.lock, which names what every package depends on.
// Caught: `ai` took Tauri in through tauri-plugin-oauth, its sign-in's
// localhost server (the app hands that in now: `pkce_login::set_redirects`).

const LOCK = readFileSync(
  join(__dirname, "../../src-tauri/Cargo.lock"),
  "utf8",
);
const LIBRARIES = ["files", "ai", "aicompat", "plugins", "export"];

const packages = new Map<string, string[]>();
for (const block of LOCK.split("[[package]]").slice(1)) {
  const name = /name = "([^"]+)"/.exec(block)?.[1];
  const deps = /dependencies = \[([^\]]*)\]/.exec(block)?.[1] ?? "";
  if (!name) continue;
  const names = [...deps.matchAll(/"([^" ]+)/g)].map((m) => m[1]);
  packages.set(name, [...(packages.get(name) ?? []), ...names]);
}

/** A way from `from` to a Tauri package, if there is one. */
const wayToTauri = (from: string): string[] | null => {
  const seen = new Set<string>();
  const walk = (name: string, way: string[]): string[] | null => {
    if (name === "tauri" || name.startsWith("tauri-")) return [...way, name];
    if (seen.has(name)) return null;
    seen.add(name);
    for (const dep of packages.get(name) ?? []) {
      const found = walk(dep, [...way, name]);
      if (found) return found;
    }
    return null;
  };
  return walk(from, []);
};

describe("the Rust libraries", () => {
  it("are in the lock file", () => {
    for (const name of LIBRARIES) expect(packages.has(name), name).toBe(true);
  });

  it.each(LIBRARIES)("%s depends on nothing of Tauri's", (name) => {
    expect(wayToTauri(name)).toBeNull();
  });
});
