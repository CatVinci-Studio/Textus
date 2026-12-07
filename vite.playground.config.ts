import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { katexWoff2Only } from "./vite.katex-fonts";
import { colorMixFallback } from "./vite.color-mix-fallback";
import { chromeScale } from "./vite.chrome-scale";
import { docZoom } from "./vite.doc-zoom";
import { thirdPartyNotices } from "./vite.third-party-notices";

/**
 * The playground, served at /playground/: the whole app in a plain web
 * page, its backend a stand-in that keeps the visitor's files in their
 * browser (src/shell/playground/). Its own build and mode, so the app's build,
 * dist/ and the e2e server stay as they are;
 * `import.meta.env.MODE === "playground"` is what turns it on.
 */

const ENTRY = "playground.html";

/** The entry is playground.html (index.html is the app's), but the page is
 *  served as /playground/ - its index.html - in the build and in dev. */
function servedAsIndex(): Plugin {
  return {
    name: "playground-index",
    // After Vite has emitted the page.
    enforce: "post",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [path, query] = (req.url ?? "").split("?");
        if (path === "/playground/" || path === "/playground/index.html")
          req.url = `/playground/${ENTRY}${query ? `?${query}` : ""}`;
        next();
      });
    },
    generateBundle(_options, bundle) {
      const page = bundle[ENTRY];
      if (page) page.fileName = "index.html";
    },
  };
}

export default defineConfig({
  mode: "playground",
  plugins: [react(), katexWoff2Only(), servedAsIndex(), thirdPartyNotices()],
  css: { postcss: { plugins: [chromeScale(), docZoom(), colorMixFallback()] } },
  base: "/playground/",
  build: {
    target: ["chrome105", "safari16"],
    // dist-playground/ is the site root the Worker serves.
    outDir: "dist-playground/playground",
    emptyOutDir: true,
    rollupOptions: { input: ENTRY },
  },
  resolve: { dedupe: ["katex"] },
  clearScreen: false,
  // Not the app's port or cache: the e2e server may be running beside it.
  server: { port: 1450, strictPort: true },
  cacheDir: "node_modules/.vite-playground",
  optimizeDeps: { entries: [ENTRY] },
});
