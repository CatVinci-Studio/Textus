// Who may import whom in src/. A layer imports from itself and from the
// layers under it, never from one above; the panels have the same kind of
// order among themselves; only platform/ imports Tauri; nothing imports
// old/. `import type` may point upward: it leaves nothing behind at run
// time.
//
//   node scripts/check-layers.mjs
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Top first.
export const LAYERS = ["shell", "panels", "editor", "ui", "platform"];
// Top first: settings shows what every panel has to set, the assistant
// and the file tree show what plugins add, plugins hand pages to export.
export const PANELS = ["settings", "ai", "files", "plugins", "export"];

// What src/ takes from outside itself: the app's version and its icon.
const OUTSIDE = [/^(\.\.\/)+package\.json$/, /^(\.\.\/)+src-tauri\/icons\//];

const IMPORT =
  /(?:^|[\n;])\s*(?:import|export)\s+(type\s+)?(?:[^"'()]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

/** The imports of one source text: { to, typeOnly }. */
export function importsOf(source) {
  return [...source.matchAll(IMPORT)].map((m) => ({
    to: m[2] ?? m[3],
    typeOnly: Boolean(m[1]),
  }));
}

/** file and target are paths under src/, "/"-separated. Returns what is
 *  wrong with the import, or null. */
export function verdict(file, to, typeOnly) {
  const [layer, part] = file.split("/");
  if (to.startsWith("@tauri-apps/")) {
    return layer === "platform" || typeOnly
      ? null
      : "Tauri is reached through src/platform/ only";
  }
  if (!to.startsWith(".")) return null;
  const target = join(dirname(file), to).split(sep).join("/");
  if (target.startsWith("..")) {
    return OUTSIDE.some((ok) => ok.test(target))
      ? null
      : "an import that leaves src/";
  }
  const [toLayer, toPart] = target.split("/");
  const from = LAYERS.indexOf(layer);
  const dest = LAYERS.indexOf(toLayer);
  // main.tsx and other files directly in src/ start the app: any layer.
  if (from < 0 || dest < 0 || typeOnly) return null;
  if (dest < from) return `${layer}/ may not import ${toLayer}/, a layer above`;
  if (layer === "panels" && toLayer === "panels") {
    const [above, below] = [PANELS.indexOf(toPart), PANELS.indexOf(part)];
    if (above >= 0 && below >= 0 && above < below)
      return `panel ${part} may not import panel ${toPart}, a panel above`;
  }
  return null;
}

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* sources(path);
    // A test may reach up for what it drives the code with.
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name))
      yield path;
  }
}

function main() {
  const src = resolve(dirname(fileURLToPath(import.meta.url)), "../src");
  const problems = [];
  for (const path of sources(src)) {
    const file = relative(src, path).split(sep).join("/");
    for (const { to, typeOnly } of importsOf(readFileSync(path, "utf8"))) {
      const wrong = verdict(file, to, typeOnly);
      if (wrong) problems.push(`src/${file}: "${to}": ${wrong}`);
    }
  }
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
