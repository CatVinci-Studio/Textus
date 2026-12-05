/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The browser build (vite.playground.config.ts). */
  readonly TEXTUS_BROWSER?: boolean;
  /** The online demo's AI endpoint (src/web/demo-ai/); `mock` in a dev
   *  server with none behind it. */
  readonly VITE_DEMO_AI_URL?: string;
}
