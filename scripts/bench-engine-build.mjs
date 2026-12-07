#!/usr/bin/env node
// The app built for the engine benchmark (bench/engine/engine-*.bench.ts): a
// production build - React's production bundle, the real chunks - with the
// dev Tauri shim switched on so a browser can drive it, and left
// unminified so the probe can name the source module behind a style write
// (each module keeps its `//#region src/...` marker). Not CI.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { build } from "vite";

const OUT = process.env.BENCH_DIST ?? "node_modules/.cache/engine-bench-dist";
// BENCH_FROM="<commit>:<path>,...": those source files as that commit had
// them, the rest as the tree has it - to run a benchmark or the WebKit
// runner (bench/webkit) against one old behaviour. Nothing on disk changes.
const older = new Map(
  (process.env.BENCH_FROM ?? "")
    .split(",")
    .filter(Boolean)
    .map((spec) => {
      const [commit, path] = spec.split(":");
      const text = execFileSync("git", ["show", `${commit}:${path}`], {
        encoding: "utf8",
      });
      return [resolve(path), text];
    }),
);

await build({
  configFile: "vite.config.ts",
  mode: "production",
  logLevel: "warn",
  build: {
    outDir: OUT,
    emptyOutDir: true,
    minify: false,
    // The startup budget counts minified bytes: an unminified entry would
    // fail it for nothing, so the entry is named out of its sight.
    rolldownOptions: { output: { entryFileNames: "assets/bench-[hash].js" } },
  },
  plugins: [
    {
      name: "bench-older-files",
      enforce: "pre",
      load: (id) => older.get(id.split("?")[0]) ?? null,
    },
    {
      name: "bench-dev-shim",
      enforce: "pre",
      transform(code, id) {
        if (!id.includes("/src/") || !code.includes("import.meta.env.DEV"))
          return null;
        return code.replaceAll("import.meta.env.DEV", "true");
      },
    },
    {
      // The editors' view classes handed to the probe (engine-probe.ts),
      // which counts their transactions and updates per island.
      name: "bench-editor-views",
      transform(code, id) {
        const key = id.includes("/prosemirror-view/dist/index.js")
          ? "__benchPM"
          : id.includes("/@codemirror/view/dist/index.js")
            ? "__benchCM"
            : null;
        if (!key) return null;
        return `${code}\nglobalThis.${key} = { EditorView };\n`;
      },
    },
  ],
});
console.log(
  `engine bench: app built into ${OUT}` +
    (older.size
      ? `, with ${[...older.keys()].join(", ")} from BENCH_FROM`
      : ""),
);
