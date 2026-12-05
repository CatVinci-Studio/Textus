import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { catalog, pluginFile, pluginsCheckout } from "../../vite.dev-plugins";

// The official plugins in the real-WebKit runner: the host serves files
// only, so the catalog the dev server would serve (/dev-plugins/) is
// written into the built frontend, from the textus-plugins checkout
// (TEXTUS_PLUGINS_DIR or a sibling).

const ROOT = resolve(import.meta.dirname, "../..");
const DIST =
  process.env.BENCH_DIST ??
  resolve(ROOT, "node_modules/.cache/engine-bench-dist");

function copy(from: string, to: string) {
  if (statSync(from).isDirectory()) {
    for (const name of readdirSync(from))
      copy(join(from, name), join(to, name));
    return;
  }
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}

/** Writes `ids`' files and the catalog into the runner's frontend. */
export function servePlugins(ids: string[], dist = DIST) {
  const root = pluginsCheckout();
  if (!root) throw new Error("No textus-plugins checkout.");
  const out = join(dist, "dev-plugins");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "index.json"), JSON.stringify(catalog(root)));
  const libs = JSON.parse(readFileSync(join(root, "libs.json"), "utf8"));
  for (const id of ids) {
    copy(join(root, "plugins", id), join(out, id));
    for (const rel of Object.keys(libs).filter((k) => k.startsWith(`${id}/`)))
      copy(pluginFile(root, rel), join(out, rel));
  }
}

/** The script that starts the window with `plugins` installed and on, and
 *  `folder` on disk, as e2e/plugin-helpers.ts `pluginsAtStart`. */
export function pluginsScript(
  plugins: Record<string, string[]>,
  folder: Record<string, string>,
) {
  const state = {
    allOn: true,
    plugins: Object.fromEntries(
      Object.entries(plugins).map(([id, granted]) => [
        id,
        { enabled: true, granted, official: true },
      ]),
    ),
  };
  return `if (window.top === window) {
    window.__devCatalogInstalled = ${JSON.stringify(Object.keys(plugins))};
    window.__devPluginState = ${JSON.stringify(state)};
    window.__devFs = ${JSON.stringify(folder)};
  }`;
}

/** A plugin's permissions, as its manifest asks. */
export function permissions(id: string): string[] {
  const root = pluginsCheckout()!;
  return (
    JSON.parse(
      readFileSync(join(root, "plugins", id, "textus-plugin.json"), "utf8"),
    ).permissions ?? []
  );
}
