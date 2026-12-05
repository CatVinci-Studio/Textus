import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { katexWoff2Only } from "./vite.katex-fonts";
import { colorMixFallback } from "./vite.color-mix-fallback";
import { chromeScale } from "./vite.chrome-scale";
import { thirdPartyNotices } from "./vite.third-party-notices";

/**
 * The online demo: the whole app in a plain web page, its backend a
 * stand-in that keeps the visitor's files in their browser (src/web/). Its
 * own build and mode, so the app's build, dist/ and the e2e server stay as
 * they are; `import.meta.env.MODE === "demo"` is what turns it on.
 */

const ENTRY = "demo.html";

/** The entry is demo.html (index.html is the app's); the site serves it
 *  as its index.html, in the build and in dev. */
function servedAsIndex(): Plugin {
  return {
    name: "demo-index",
    enforce: "post",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [path, query] = (req.url ?? "").split("?");
        if (path === "/" || path === "/index.html")
          req.url = `/${ENTRY}${query ? `?${query}` : ""}`;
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
  mode: "demo",
  plugins: [react(), katexWoff2Only(), servedAsIndex(), thirdPartyNotices()],
  css: { postcss: { plugins: [chromeScale(), colorMixFallback()] } },
  // Relative, so the site can serve it under any path (an iframe's /demo/).
  base: "./",
  build: {
    target: ["chrome105", "safari16"],
    outDir: "dist-demo",
    emptyOutDir: true,
    rollupOptions: { input: ENTRY },
  },
  resolve: { dedupe: ["katex"] },
  clearScreen: false,
  // Not the app's port or cache: the e2e server may be running beside it.
  server: { port: 1451, strictPort: true },
  cacheDir: "node_modules/.vite-demo",
  optimizeDeps: { entries: [ENTRY] },
});
