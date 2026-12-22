import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { emit, openApp, settled } from "./helpers";
import { openPath, tabFrame } from "./plugin-helpers";

// The document's zoom as each kind of plugin page takes it, a block that
// asks for no `zoom: "fixed"` as before it existed: a block grows with
// the document (its root's CSS zoom, or its text scale with "scale"), its
// frame as tall as its page at every zoom; a tab is left out of it unless
// it asks (`zoom: "page"`), then told it.

const manifest = {
  id: "example.zooms",
  name: "Zooms",
  version: "0.1.0",
  publisher: "example",
  main: "host.js",
  engines: { textus: ">=1.4.11" },
  contributes: {
    codeBlocks: [
      { language: "plain" },
      { language: "small", size: "interface" },
      { language: "scaled", zoom: "scale" },
    ],
    customEditors: [
      {
        viewType: "example.zooms.still",
        displayName: "Still",
        filenamePatterns: ["*.zz"],
      },
      {
        viewType: "example.zooms.told",
        displayName: "Told",
        filenamePatterns: ["*.zp"],
        zoom: "page",
      },
    ],
  },
};

// Each page: a line at its text scale, 80px under it, and what it was
// told (its zoom and scale) and has (its root's CSS zoom).
const host = `exports.activate = function () {
  var page = '<p id="line" style="margin:0;font-size:calc(13px * var(--ui-text-scale, 1))">Aa</p><div style="height:80px"></div>' +
    '<script>var api = acquireTextusApi();' +
    'var show = function () { var l = document.getElementById("line");' +
    'l.dataset.zoom = String(api.view.zoom); l.dataset.scale = String(api.view.scale);' +
    'l.dataset.root = document.documentElement.style.zoom || "1"; };' +
    'api.onDidChangeView(show); show();</scr' + 'ipt>';
  ["plain", "small", "scaled"].forEach(function (language) {
    textus.views.registerCodeBlock(language, {
      render: function (block, webview) { webview.html = page; },
    });
  });
  ["still", "told"].forEach(function (name) {
    textus.views.registerFileEditor("example.zooms." + name, {
      resolve: function (document, webview) { webview.html = page; },
    });
  });
};`;

const BLOCKS = ["plain", "small", "scaled"] as const;

async function open(page: Page, zoom: number) {
  await page.addInitScript(
    ({ manifest, host }) => {
      if (window.top !== window) return;
      const w = window;
      w.__devPlugins = [
        {
          id: manifest.id,
          dir: `/plugins/${manifest.id}`,
          manifest: JSON.stringify(manifest),
          dev: false,
          files: { "host.js": host },
        },
      ];
      w.__devFs = {
        "/work/a.md":
          "Text above.\n\n```plain\n\n```\n\n```small\n\n```\n\n```scaled\n\n```\n\nBelow.\n",
        "/work/still.zz": "x",
        "/work/told.zp": "x",
      };
      w.__devPluginState = {
        allOn: true,
        plugins: { [manifest.id]: { enabled: true, granted: [] } },
      };
    },
    { manifest, host },
  );
  await page.setViewportSize({ width: 1400, height: 1000 });
  await openApp(page, { settings: { menuBarShown: false, zoom } });
}

const blocks = (page: Page) =>
  page.locator('[data-active-tab="true"] .plugin-code-block');

/** What a page was told and has, and its frame's and line's heights. */
async function measure(frame: FrameLocator, box: () => Promise<number>) {
  const line = frame.locator("#line");
  await expect(line).toHaveAttribute("data-zoom", /./);
  const [zoom, scale, root] = await Promise.all(
    ["zoom", "scale", "root"].map(
      async (k) => Number(await line.getAttribute(`data-${k}`)) || 0,
    ),
  );
  return {
    zoom,
    scale,
    root,
    frame: await box(),
    line: (await line.boundingBox())!.height,
    // How far its page runs past the frame, in its own px: 0 when the
    // frame shows it all, without a scroll.
    over: await frame
      .locator("html")
      .evaluate((html) => html.scrollHeight - html.clientHeight),
  };
}

async function measureBlocks(page: Page) {
  await settled(page);
  const out: Record<string, Awaited<ReturnType<typeof measure>>> = {};
  for (const [i, language] of BLOCKS.entries()) {
    const block = blocks(page).nth(i);
    out[language] = await measure(
      block.frameLocator("iframe"),
      async () => (await block.locator("iframe").boundingBox())!.height,
    );
  }
  return out;
}

async function measureTab(page: Page, path: string) {
  await openPath(page, path);
  await settled(page);
  return measure(
    tabFrame(page),
    async () =>
      (await page
        .locator('[data-active-tab="true"] .plugin-webview-frame')
        .boundingBox())!.height,
  );
}

const near = (a: number, b: number, by = 1.5) =>
  expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThan(by);

type Drawn = Awaited<ReturnType<typeof measure>>;

/** `to` is `from` zoomed by `zoom`: its text, and its frame - all of it
 *  for a root zoomed, only its text's share for "scale", whose own px
 *  stay the screen's. */
function grown(language: string, from: Drawn, to: Drawn, zoom: number) {
  near(to.line, from.line * zoom, 1.5);
  if (language === "scaled")
    near(to.frame - to.line, from.frame - from.line, 2);
  else near(to.frame, from.frame * zoom, 2);
}

test("plugin pages without a fixed zoom take the document's zoom as they did: blocks grow with it, tabs only when they ask", async ({
  browser,
}) => {
  // Three zooms, three blocks and two tabs, each laid out and measured
  // in turn: some 4 s here, past 30 s on a loaded CI runner's WebKit.
  test.slow();
  const at: Record<number, Awaited<ReturnType<typeof measureBlocks>>> = {};
  for (const zoom of [1, 0.8, 1.5]) {
    const page = await browser.newPage();
    await open(page, zoom);
    await openPath(page, "/work/a.md");
    await expect(blocks(page)).toHaveCount(3);
    const b = (at[zoom] = await measureBlocks(page));
    // A block is told the document's zoom and drawn at it: "css" (the
    // default, and with size: "interface") as its root's zoom, "scale"
    // as its text scale over px that stay the screen's.
    for (const language of BLOCKS) near(b[language].zoom, zoom, 0.001);
    near(b.plain.root, zoom, 0.001);
    near(b.small.root, zoom, 0.001);
    near(b.scaled.root, 1, 0.001);
    if (at[1]) near(b.scaled.scale, at[1].scaled.scale * zoom, 0.01);
    // Its frame as tall as its page, all of it shown.
    for (const language of BLOCKS)
      expect(b[language].over, language).toBeLessThanOrEqual(0);
    // A tab that asks nothing: not told the zoom, not zoomed.
    const still = await measureTab(page, "/work/still.zz");
    expect(still.zoom).toBe(1);
    expect(still.root).toBe(1);
    // One that asks for it: told the zoom, its root left to it.
    const told = await measureTab(page, "/work/told.zp");
    near(told.zoom, zoom, 0.001);
    expect(told.root).toBe(1);
    expect(Math.abs(told.line - still.line)).toBeLessThan(1);
    await page.close();
  }
  // Each block's text and frame grow in step with the zoom.
  for (const zoom of [0.8, 1.5])
    for (const language of BLOCKS)
      grown(language, at[1][language], at[zoom][language], zoom);
});

test("a block's frame follows Cmd +/- to its page's height, and keeps it when the document is opened again", async ({
  page,
}) => {
  await open(page, 1);
  await openPath(page, "/work/a.md");
  await expect(blocks(page)).toHaveCount(3);
  const before = await measureBlocks(page);
  // 1 to 1.5 in three steps (1.1, 1.25, 1.5).
  for (let i = 0; i < 3; i++) await emit(page, "menu-zoom-in");
  await expect(
    blocks(page).first().frameLocator("iframe").locator("#line"),
  ).toHaveAttribute("data-zoom", "1.5");
  const zoomed = await measureBlocks(page);
  for (const language of BLOCKS) {
    near(zoomed[language].zoom, 1.5, 0.001);
    grown(language, before[language], zoomed[language], 1.5);
    expect(zoomed[language].over, language).toBeLessThanOrEqual(0);
  }
  // Away and back: drawn at the height its page last told, at this zoom.
  await openPath(page, "/work/still.zz");
  await settled(page);
  await openPath(page, "/work/a.md");
  await expect(blocks(page)).toHaveCount(3);
  const again = await measureBlocks(page);
  for (const language of BLOCKS) {
    near(again[language].frame, zoomed[language].frame, 2);
    expect(again[language].over, language).toBeLessThanOrEqual(0);
  }
});
