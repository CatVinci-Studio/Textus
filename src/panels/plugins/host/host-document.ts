import { HOST_RUNTIME } from "./host-runtime";
import { TEXT_RUNTIME as textRuntime } from "./text-runtime";
import { inElement, RPC_SOURCE } from "./frames";

/** No network and no other script. Pictures from bytes already in hand and
 *  inline styles, so an export format can draw its page (an image card made
 *  through an SVG foreignObject onto a canvas) the way a plugin's webview
 *  can: the export HTML arrives with its pictures inlined as data: URLs. */
export const HOST_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; img-src data: blob:; style-src 'unsafe-inline'";

/** The host's page: the runtime, then the plugin's code wrapped as a
 *  CommonJS module. No network, no other script. Kept apart from frames.ts
 *  so the runtime loads with the broker, not at startup. `background`: its
 *  background code, which gets no editor or UI. */
export function hostDocument(pluginCode: string, background = false): string {
  return [
    "<!doctype html><html><head><meta charset='utf-8'>",
    `<meta http-equiv="Content-Security-Policy" content="${HOST_CSP}">`,
    ...(background
      ? ["<script>window.__textusBackground = true;</script>"]
      : []),
    `<script>${inElement(`${RPC_SOURCE}\n${textRuntime}\n${HOST_RUNTIME}`, "script")}</script>`,
    `<script>__textusDefine(function (module, exports, textus) {\n${inElement(pluginCode, "script")}\n});</script>`,
    "</head><body></body></html>",
  ].join("\n");
}
