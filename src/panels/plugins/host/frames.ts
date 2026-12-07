import { pluginString } from "./plugin-string";
import { WEBVIEW_RUNTIME as webviewRuntime } from "./webview-runtime";
import pageKitRuntime from "./runtime/page-kit.js?raw";
import pageToolsRuntime from "./runtime/page-tools.js?raw";
import pageDragCoreRuntime from "./runtime/page-drag-core.js?raw";
import { PAGE_RULES_SOURCE } from "./page-rules";
import pageDragRuntime from "./runtime/page-drag.js?raw";
import { TEXT_RUNTIME as textRuntime } from "./text-runtime";
import tooltipCss from "../../../ui/controls/Tooltip.css?inline";
import componentsCss from "../../../ui/controls/components.css?inline";
import iconMasksCss from "../../../ui/controls/icon-masks.css?inline";
import controlsCss from "../../../ui/controls/controls.css?inline";
import paneCss from "../../../ui/controls/pane.css?inline";
import progressCss from "../../../ui/controls/progress.css?inline";
import bubbleCss from "../../../ui/controls/bubble.css?inline";
import designSystemCss from "../../../ui/tokens/design-system.css?inline";
import motionCss from "../../../ui/motion/motion.css?inline";
// Processed as the app's own are, their lengths scaled (vite.chrome-scale.ts).
import pluginUiCss from "./runtime/plugin-ui.css?inline";

/** The window's own stylesheets, as one: a plugin page's controls are the
 *  app's, from the same rules. Their @imports are inlined here. */
const SHARED_CSS = [
  motionCss,
  designSystemCss.replace(/^@import [^;]+;$/gm, ""),
  componentsCss,
  iconMasksCss,
  controlsCss,
  paneCss,
  progressCss,
  bubbleCss,
  tooltipCss,
].join("\n");
import { createEndpoint, type Endpoint, type Handlers } from "./rpc";
import { escapeHtml } from "../../../platform/utils/html";
import { revealScrollBars } from "../../../ui/controls/scroll-reveal";

/**
 * The sandboxed frames a plugin runs in: its hidden host and its webviews.
 * Without `allow-same-origin` the origin is opaque, and the CSP keeps it off
 * the network; everything goes through one MessagePort.
 */

/** The RPC endpoint as source, for the frames' runtimes. */
export const RPC_SOURCE = `var createEndpoint = ${createEndpoint.toString()};\nvar localized = ${pluginString.toString()};`;

/** Every scroller of a webview's page shows its bars as the window's do. */
const SCROLL_REVEAL_SOURCE = `(${revealScrollBars.toString()})("*");`;

/** Text inside a `<script>`/`<style>` element can't hold its end tag; a
 *  script can't hold "<!--" and "<script" either, which take the HTML
 *  parser past its end (a bundled Markdown parser has both in its rules).
 *  `\x3C` reads as "<" in a string, a template or a regex alike. */
export function inElement(code: string, tag: "script" | "style"): string {
  const ended = code.replace(new RegExp(`</(${tag})`, "gi"), "<\\/$1");
  return tag === "script" ? ended.replace(/<(?=!--|script)/gi, "\\x3C") : ended;
}

/** The plugins' own files, as served on macOS and Linux, and on Windows. */
const PLUGIN_FILES = "textus-plugin: http://textus-plugin.localhost";

/** A webview's CSP: its own inline and `data:`/`blob:` content and the
 *  plugins' files; from the HTTPS hosts its plugin was granted
 *  (`network:`), pictures and frames. Its requests go through its plugin. */
export function webviewCsp(hosts: readonly string[]): string {
  const granted = hosts
    .map((host) => (host === "*" ? "https:" : `https://${host}`))
    .join(" ");
  const frames = granted || "'none'";
  return [
    "default-src 'none'",
    `script-src 'unsafe-inline' 'wasm-unsafe-eval' data: blob: ${PLUGIN_FILES}`,
    `style-src 'unsafe-inline' data: ${PLUGIN_FILES}`,
    `img-src data: blob: ${PLUGIN_FILES} ${granted}`.trimEnd(),
    `font-src data: ${PLUGIN_FILES}`,
    `media-src data: blob: ${PLUGIN_FILES}`,
    `connect-src data: blob: ${PLUGIN_FILES}`,
    `worker-src data: blob: ${PLUGIN_FILES}`,
    `frame-src ${frames}`,
  ].join("; ");
}

/** A webview's page: the plugin's HTML with the policy, theme, UI kit and
 *  runtime first in its head. */
export function webviewDocument(
  html: string,
  options: {
    themeCss: string;
    dark: boolean;
    frameHosts: readonly string[];
    /** The UI's language and the plugin's strings, there before its scripts run. */
    language: string;
    l10n: Record<string, Record<string, string>>;
    /** A floating view's page: no background of its own, so what the
     *  plugin draws floats on its own. */
    floating?: boolean;
    /** A sidebar tab's page: the sidebar's own colour behind it. */
    sidebar?: boolean;
    /** The zoom the page draws itself at, from its first paint. */
    zoom?: number;
    /** The room a block leaves its source button, in page px. */
    sourceRoom?: number;
    /** The most its frame is drawn tall, in page px. */
    maxHeight?: number;
  },
): string {
  const locale = JSON.stringify({
    language: options.language,
    l10n: options.l10n,
  });
  // The policy first of all, ahead of any of the plugin's bytes: put after
  // its <head>, a <head> in a comment or after a script kept it out of the
  // page's head, where it applies.
  const policy = [
    "<meta charset='utf-8'>",
    `<meta http-equiv="Content-Security-Policy" content="${webviewCsp(options.frameHosts)}">`,
  ].join("\n");
  const head = [
    `<style id="textus-theme">${inElement(options.themeCss, "style")}</style>`,
    `<style id="textus-ui">${inElement(pluginUiCss, "style")}</style>`,
    `<style id="textus-shared">${inElement(SHARED_CSS, "style")}</style>`,
    `<script type="application/json" id="textus-locale">${inElement(locale, "script")}</script>`,
    `<script>${inElement(`${RPC_SOURCE}\n${SCROLL_REVEAL_SOURCE}\n${textRuntime}\n${webviewRuntime}\n${PAGE_RULES_SOURCE}\n${pageKitRuntime}\n${pageToolsRuntime}\n${pageDragCoreRuntime}\n${pageDragRuntime}`, "script")}</script>`,
  ].join("\n");
  const theme = options.dark ? "dark" : "light";
  // Into the plugin's own <head> if it has one, so its <meta> and styles
  // come after ours; else ahead of everything.
  const at = /<head(\s[^>]*)?>/i.exec(html);
  const inner = at
    ? html.slice(0, at.index + at[0].length) +
      head +
      html.slice(at.index + at[0].length)
    : `<html><head>${head}</head><body>${html}</body></html>`;
  // After a doctype of its own (before it, the page would lose standards
  // mode); else one of ours.
  const doctype = /^\s*<!doctype[^>]*>/i.exec(inner);
  const page = doctype
    ? doctype[0] + policy + inner.slice(doctype[0].length)
    : `<!doctype html>${policy}${inner}`;
  // The window's platform too, so the shared controls take the phone's
  // sizes on a phone.
  const { windowChrome, platform } = document.documentElement.dataset;
  const platformAttrs = [
    windowChrome ? ` data-window-chrome="${windowChrome}"` : "",
    platform ? ` data-platform="${platform}"` : "",
    options.floating ? " data-floating" : "",
    options.sidebar ? " data-sidebar" : "",
  ].join("");
  // The UI's language as the page's, for its hyphens, quotes and voice: a
  // `lang` the page left as "{{lang}}" (or none) takes it.
  const lang = ` lang="${escapeHtml(options.language)}"`;
  // Its zoom, its source button's room and its height's limit from its
  // first paint.
  const rootStyle = [
    options.zoom && options.zoom !== 1 ? `zoom: ${options.zoom};` : "",
    options.sourceRoom ? `--block-source-room: ${options.sourceRoom}px;` : "",
    options.maxHeight ? `--block-max-height: ${options.maxHeight}px;` : "",
  ]
    .join(" ")
    .trim();
  return page.replace(/<html(\s[^>]*)?>/i, (tag) => {
    const named = tag.replace(/\slang="\{\{lang\}\}"/i, "");
    // Ahead of a style of the page's own, which may set its zoom itself.
    const styled = !rootStyle
      ? named
      : /\sstyle="/i.test(named)
        ? named.replace(/\sstyle="/i, (at) => `${at}${rootStyle} `)
        : named.replace(/>$/, ` style="${rootStyle}">`);
    return styled.replace(
      />$/,
      `${/\slang=/i.test(named) ? "" : lang}${/data-theme=/i.test(named) ? "" : ` data-theme="${theme}"`}${platformAttrs}>`,
    );
  });
}

/** A sandboxed frame, not yet in the page. */
export function sandboxedFrame(
  srcdoc: string,
  title: string,
  { fullscreen = false } = {},
): HTMLIFrameElement {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  // A page may fill the screen (a deck presented); the user leaves with Esc.
  if (fullscreen) frame.setAttribute("allow", "fullscreen");
  frame.setAttribute("title", title);
  // Referrers name the app's page; a plugin's frame of a web page
  // shouldn't tell that page where it is shown.
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.srcdoc = srcdoc;
  return frame;
}

/**
 * The window's link to a sandboxed frame's page. It connects when the page
 * has loaded - its scripts, and their listener for `init`, have run by then:
 * a new channel, `init` sent with its port. Only a load the window asked for
 * is connected: a load it didn't (the page sent itself elsewhere, or the
 * frame was put back in the page) loads the window's page again, so no
 * other page is ever handed the port.
 */
export class FrameLink {
  /** The connected page's endpoint; null between loads. */
  endpoint: Endpoint | null = null;
  /** The first connection; rejects if the link closes first. */
  readonly ready: Promise<Endpoint>;
  private asked = true;
  private settle: { resolve(e: Endpoint): void; reject(e: Error): void };

  constructor(
    private readonly frame: HTMLIFrameElement,
    private readonly handlers: Handlers,
    private readonly init: () => Record<string, unknown>,
    private readonly onConnect: (endpoint: Endpoint) => void = () => {},
  ) {
    let settle!: FrameLink["settle"];
    this.ready = new Promise<Endpoint>((resolve, reject) => {
      settle = { resolve, reject };
    });
    // Unread when no one waits for it.
    this.ready.catch(() => {});
    this.settle = settle;
    frame.addEventListener("load", this.loaded);
  }

  private readonly loaded = () => {
    this.endpoint?.close();
    this.endpoint = null;
    if (!this.asked) {
      this.asked = true;
      // The same attribute set again loads it again.
      this.frame.setAttribute(
        "srcdoc",
        this.frame.getAttribute("srcdoc") ?? "",
      );
      return;
    }
    this.asked = false;
    const channel = new MessageChannel();
    const endpoint = createEndpoint(channel.port1, this.handlers);
    this.endpoint = endpoint;
    this.frame.contentWindow?.postMessage(
      { textus: "init", ...this.init() },
      "*",
      [channel.port2],
    );
    this.settle.resolve(endpoint);
    this.onConnect(endpoint);
  };

  close(): void {
    this.frame.removeEventListener("load", this.loaded);
    this.endpoint?.close();
    this.endpoint = null;
    this.settle.reject(new Error("Closed"));
  }
}

/** Where the hosts' frames live: out of sight, still running. */
export function hostsContainer(): HTMLElement {
  let box = document.getElementById("plugin-hosts");
  if (!box) {
    box = document.createElement("div");
    box.id = "plugin-hosts";
    box.className = "plugin-hosts";
    box.setAttribute("aria-hidden", "true");
    document.body.append(box);
  }
  return box;
}
