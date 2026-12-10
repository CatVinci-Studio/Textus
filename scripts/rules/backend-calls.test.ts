import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// One way to Rust: the functions generated from its commands
// (src/platform/bindings/), grouped in src/platform/backend.ts. No other
// file calls a command by its name. Three kinds of file may: the generated
// ones, backend-bytes.ts (raw bytes, which no function is generated for)
// and native-files.ts (the mobile group: Swift, Kotlin and two commands
// only a phone's build has). The dev shim answers commands in the browser
// and so names them. A plugin's calls take the same way: nothing under
// src/panels/plugins/ reaches Tauri itself.
// Caught: the plugins' byte calls named their commands themselves, and two
// commands no wrapper had called since before 1.4.11.

const SRC = join(__dirname, "../../src");

const files = (dir: string, out: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files(path, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
};
// With "/" on Windows too, as the patterns below are written.
const rel = (path: string) => path.slice(SRC.length + 1).replaceAll("\\", "/");
const isTest = (path: string) =>
  /\.test\.tsx?$/.test(path) || /test-kit\.ts$/.test(path);

const GENERATED = /^platform\/bindings\//;
const BY_NAME = ["platform/backend-bytes.ts", "platform/native-files.ts"];
const SHIM = /^shell\/dev\//;

const sources = files(SRC)
  .filter((path) => !isTest(path))
  .map((path) => ({ path: rel(path), text: readFileSync(path, "utf8") }));

/** Every command a function is generated for. */
const commands = new Set(
  sources
    .filter((file) => GENERATED.test(file.path))
    .flatMap((file) =>
      [
        ...file.text.matchAll(/__TAURI_INVOKE(?:<[^(]*>)?\(\s*"([a-z0-9_]+)"/g),
      ].map((m) => m[1]),
    ),
);

describe("the way to Rust", () => {
  it("has generated functions to check against", () => {
    expect(commands.size).toBeGreaterThan(300);
  });

  it("is the generated functions: nothing else takes Tauri's invoke", () => {
    const takers = sources
      .filter(
        (file) =>
          !GENERATED.test(file.path) &&
          !BY_NAME.includes(file.path) &&
          !SHIM.test(file.path),
      )
      .filter((file) =>
        /import[^;]*\binvoke\b[^;]*from\s+"@tauri-apps\/api\/core"|\b__TAURI_INTERNALS__\s*\.\s*invoke\b/.test(
          file.text,
        ),
      )
      .map((file) => file.path);
    expect(takers).toEqual([]);
  });

  it("names no command in a call outside them", () => {
    // A command's name as the first argument of any call: `x("read_file",`.
    const named = /\b[A-Za-z_$][\w$.]*(?:<[^()]*>)?\(\s*"([a-z][a-z0-9_]+)"/g;
    const callers = sources
      .filter(
        (file) =>
          !GENERATED.test(file.path) &&
          !BY_NAME.includes(file.path) &&
          !SHIM.test(file.path),
      )
      .flatMap((file) =>
        [...file.text.matchAll(named)]
          .filter((m) => m[1].includes("_") && commands.has(m[1]))
          .map((m) => `${file.path}: ${m[0]}`),
      );
    expect(callers).toEqual([]);
  });

  it("is the plugins' way too: their code reaches Tauri through the platform", () => {
    const direct = sources
      .filter((file) => /^panels\/plugins\//.test(file.path))
      .filter((file) =>
        /from\s+"@tauri-apps\/|platform\/backend(?:-bytes)?"/.test(file.text),
      )
      .map((file) => file.path);
    expect(direct).toEqual([]);
  });
});
