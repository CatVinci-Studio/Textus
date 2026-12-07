// @vitest-environment jsdom
import { ESLint } from "eslint";
import { expect, it, vi } from "vitest";
import { WEBVIEW_RUNTIME as webview } from "../webview-runtime";
import { standIn } from "../../../../platform/utils/stand-in";

type Handlers = Record<string, (params: unknown) => void>;
type Page = {
  visible: boolean;
  onDidChangeVisibility: (fn: (v: boolean) => void) => { dispose(): void };
  onDidReceiveMessage: (fn: (m: unknown) => void) => { dispose(): void };
  onMessage: (fn: (m: unknown) => void) => { dispose(): void };
};

it("keeps what the plugin sent before the page listens, and logs its errors", async () => {
  let handlers: Handlers = {};
  const sent: [string, unknown][] = [];
  const scope = standIn<Record<string, unknown>>(window);
  scope.createEndpoint = (_port: unknown, h: Handlers) => {
    handlers = h;
    return {
      notify: (method: string, params: unknown) => sent.push([method, params]),
      call: async () => null,
    };
  };
  scope.localized = (_l: unknown, _lang: string, key: string) => key;
  (0, eval)(webview);
  window.dispatchEvent(
    new MessageEvent("message", {
      source: window.parent,
      data: { textus: "init" },
      ports: [new MessageChannel().port1],
    }),
  );
  // A page that listens only for DOM messages keeps no more than a few.
  for (let i = 0; i < 200; i++) handlers.message({ message: i });
  handlers.message({ message: "early" });
  const page = scope.textus as Page;
  const got: unknown[] = [];
  page.onDidReceiveMessage((m) => got.push(m));
  handlers.message({ message: "later" });
  const old: unknown[] = [];
  page.onMessage((m) => old.push(m));
  handlers.message({ message: "both" });
  expect(got.length).toBeLessThan(60);
  expect(got.slice(-3)).toEqual(["early", "later", "both"]);
  expect(old).toEqual(["both"]);

  // Told as it goes out of sight, the moment to keep its state.
  const seen: boolean[] = [];
  page.onDidChangeVisibility((v) => seen.push(v));
  handlers.visible({ visible: false });
  handlers.visible({ visible: false });
  handlers.visible({ visible: true });
  expect(seen).toEqual([false, true]);
  expect(page.visible).toBe(true);

  // Its console errors reach the plugin's log.
  console.error("bad", { n: 1 });
  await new Promise((r) => setTimeout(r, 0));
  expect(sent).toContainEqual([
    "log",
    { level: "error", message: 'bad {"n":1}' },
  ]);
});

// The runtime as the test above put it in the window.
it("offers a page two fingers' pinch as the ctrl+wheel it zooms by, where no gesture events come", () => {
  const canvas = document.createElement("div");
  document.body.append(canvas);
  document.elementFromPoint = () => canvas;
  const steps: number[] = [];
  const zoomsItself = (e: WheelEvent) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    steps.push(e.deltaY);
  };
  const fingers = (type: string, apart: number) => {
    const e = new Event(type, { cancelable: true });
    Object.assign(e, {
      touches: [
        { clientX: 100, clientY: 100 },
        { clientX: 100 + apart, clientY: 100 },
      ],
    });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };

  canvas.addEventListener("wheel", zoomsItself);
  // Its touchmove listener is there before the touch: Chromium makes the
  // moves uncancelable when one comes only with the second finger.
  const added = vi.spyOn(window, "addEventListener");
  fingers("touchstart", 50);
  expect(added.mock.calls.map(([type]) => type)).not.toContain("touchmove");
  added.mockRestore();
  // Twice as far apart: one step in, and the web view does nothing else.
  expect(fingers("touchmove", 100)).toBe(true);
  expect(steps).toHaveLength(1);
  expect(steps[0]).toBeCloseTo(-100 * Math.log(2));

  // One finger is left to scroll.
  const one = new Event("touchmove", { cancelable: true });
  Object.assign(one, { touches: [{ clientX: 100, clientY: 100 }] });
  window.dispatchEvent(one);
  expect(one.defaultPrevented).toBe(false);

  // A page that doesn't zoom itself keeps the touch as it was.
  canvas.removeEventListener("wheel", zoomsItself);
  fingers("touchstart", 50);
  expect(fingers("touchmove", 100)).toBe(false);

  // WebKit's own gesture events answer a pinch there: not twice.
  canvas.addEventListener("wheel", zoomsItself);
  Object.assign(window, { ongesturestart: null });
  fingers("touchstart", 50);
  expect(fingers("touchmove", 100)).toBe(false);
  expect(steps).toHaveLength(1);
  delete (window as { ongesturestart?: unknown }).ongesturestart;
});

it("applies a view at once: its theme rewritten only when changed, its zoom, and the height it makes answered", async () => {
  let handlers: Handlers = {};
  const sent: [string, unknown][] = [];
  const scope = standIn<Record<string, unknown>>(window);
  scope.createEndpoint = (_port: unknown, h: Handlers) => {
    handlers = h;
    return {
      notify: (method: string, params: unknown) => sent.push([method, params]),
      call: async () => null,
    };
  };
  document.body.replaceChildren();
  const content = document.createElement("div");
  document.body.append(content);
  let tall = 100;
  content.getBoundingClientRect = () =>
    standIn<DOMRect>({ height: tall, bottom: tall });
  (0, eval)(webview);
  const view = {
    seq: 1,
    zoom: 1,
    scale: 1,
    ratio: 1,
    css: ":root{--a:1}",
    dark: false,
  };
  window.dispatchEvent(
    new MessageEvent("message", {
      source: window.parent,
      data: { textus: "init", view },
      ports: [new MessageChannel().port1],
    }),
  );
  // What it sent before it was connected has gone.
  await new Promise((r) => setTimeout(r, 0));
  const theme = document.getElementById("textus-theme")!;
  const rewrites: number[] = [];
  new MutationObserver(() => rewrites.push(1)).observe(theme, {
    childList: true,
  });
  sent.length = 0;
  tall = 150;
  // A page lays itself out as it is told, before it is measured.
  const page = scope.textus as {
    view: { zoom: number; scale: number; ratio: number };
    onDidChangeView: (fn: (v: { zoom: number }) => void) => void;
    onWillClose: (fn: () => void) => void;
  };
  page.onDidChangeView((v) => sent.push(["told", v.zoom]));
  handlers.view({ seq: 2, zoom: 1.5, scale: 1, ratio: 1.5 });
  // Measured and answered in the same task, tagged with its view.
  expect(sent).toEqual([
    ["told", 1.5],
    ["height", { height: 150, full: 150, seq: 2 }],
  ]);
  expect(page.view).toEqual({ zoom: 1.5, scale: 1, ratio: 1.5 });
  sent.length = 0;
  expect(document.documentElement.style.zoom).toBe("1.5");
  // The same height answers a view all the same.
  handlers.view({
    seq: 3,
    zoom: 1,
    scale: 1,
    ratio: 1,
    css: ":root{--a:1}",
    dark: true,
  });
  expect(sent[1]).toEqual(["height", { height: 150, full: 150, seq: 3 }]);
  // The width its content needs, said once per change; null lets go.
  sent.length = 0;
  const widths = scope.textus as {
    setContentWidth: (width: number | null) => void;
  };
  widths.setContentWidth(812.4);
  widths.setContentWidth(813);
  widths.setContentWidth(null);
  expect(sent).toEqual([
    ["contentWidth", { width: 813 }],
    ["contentWidth", { width: null }],
  ]);
  // Told as it goes, before its own pagehide.
  const closing: string[] = [];
  page.onWillClose(() => closing.push("will close"));
  window.addEventListener("pagehide", () => closing.push("pagehide"));
  window.dispatchEvent(new Event("pagehide"));
  expect(closing).toEqual(["will close", "pagehide"]);
  expect(document.documentElement.style.zoom).toBe("");
  expect(document.documentElement.dataset.theme).toBe("dark");
  await Promise.resolve();
  expect(rewrites).toEqual([]);
});

const LINT_TIMEOUT = 30_000;

it(
  "is one clean script once its parts are joined",
  async () => {
    const [result] = await new ESLint().lintText(webview, {
      filePath: "src/panels/plugins/host/runtime/webview.js",
    });
    expect(result.messages.map((m) => `${m.line}: ${m.message}`)).toEqual([]);
  },
  // Starts ESLint and its TypeScript parser cold: seconds on a busy runner.
  LINT_TIMEOUT,
);
