import { expect, test, type Page } from "@playwright/test";
import { emit, openApp, PHONE, settled } from "./helpers";
import { openPath } from "./plugin-helpers";

// A block whose manifest asks for `zoom: "fixed"` is drawn at the
// interface's size whatever the document's zoom and text size; one that
// asks for `width: "full"` is as wide as the editor, from the page's left
// margin, at any text width. A block that asks neither stays the
// document's.

const manifest = {
  id: "example.board",
  name: "Board",
  version: "0.1.0",
  publisher: "example",
  main: "host.js",
  engines: { textus: ">=1.5.1" },
  contributes: {
    codeBlocks: [
      { language: "board", frame: "none", zoom: "fixed", width: "full" },
      { language: "note", frame: "none" },
    ],
  },
};

// Each page: a line of text at its text scale, 80px under it, the zoom
// it was told.
const host = `exports.activate = function () {
  var page = '<p id="line" style="margin:0;font-size:calc(13px * var(--ui-text-scale, 1))">Aa</p><div style="height:80px"></div>' +
    '<script>var api = acquireTextusApi();' +
    'var show = function () { document.getElementById("line").dataset.zoom = String(api.view.zoom); };' +
    'api.onDidChangeView(show); show();</scr' + 'ipt>';
  ["board", "note"].forEach(function (language) {
    textus.views.registerCodeBlock(language, {
      render: function (block, webview) { webview.html = page; },
    });
  });
};`;

async function open(page: Page, settings: Record<string, unknown> = {}) {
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
          "Text above.\n\n```board\n\n```\n\n```note\n\n```\n\nBelow.\n",
      };
      w.__devPluginState = {
        allOn: true,
        plugins: { [manifest.id]: { enabled: true, granted: [] } },
      };
    },
    { manifest, host },
  );
  await openApp(page, { settings: { menuBarShown: false, ...settings } });
  await openPath(page, "/work/a.md");
  await expect(blocks(page)).toHaveCount(2);
  await expect(line(page, 0)).toHaveAttribute("data-zoom", /./);
  await expect(line(page, 1)).toHaveAttribute("data-zoom", /./);
}

const blocks = (page: Page) =>
  page.locator('[data-active-tab="true"] .plugin-code-block');
const line = (page: Page, i: number) =>
  blocks(page).nth(i).frameLocator("iframe").locator("#line");

/** Each block's frame height and its text's size, on screen. */
const drawn = (page: Page) =>
  Promise.all(
    [0, 1].map(async (i) => ({
      height: (await blocks(page).nth(i).locator("iframe").boundingBox())!
        .height,
      text: (await line(page, i).boundingBox())!.height,
      zoom: await line(page, i).getAttribute("data-zoom"),
    })),
  );

/** The blocks' edges, the text's and the page's margins in the pane. */
const edges = (page: Page) =>
  page.evaluate(() => {
    const tab = '[data-active-tab="true"]';
    const text = document
      .querySelector(`${tab} .ProseMirror`)!
      .getBoundingClientRect();
    const pane = document.querySelector<HTMLElement>(`${tab} .editor-scroll`)!;
    const column = pane.querySelector(".editor-content")!;
    const margin = parseFloat(getComputedStyle(column).paddingLeft);
    const left = pane.getBoundingClientRect().left;
    const [board, note] = [
      ...document.querySelectorAll(`${tab} .plugin-code-block`),
    ].map((b) => b.getBoundingClientRect());
    return {
      text: { left: text.left, right: text.right },
      page: { left: left + margin, right: left + pane.clientWidth - margin },
      board: { left: board.left, right: board.right },
      note: { left: note.left, right: note.right },
    };
  });

test("a fixed block keeps the interface's size through the document's zoom and text size", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page, { docTextSize: 24 });
  await settled(page);
  const before = await drawn(page);
  // Told no zoom; its text at the interface's size, under the
  // document's.
  expect(before[0].zoom).toBe("1");
  expect(before[0].text).toBeLessThan(before[1].text * 0.75);
  await emit(page, "menu-zoom-in");
  await emit(page, "menu-zoom-in");
  await expect(line(page, 1)).toHaveAttribute("data-zoom", "1.25");
  await settled(page);
  const after = await drawn(page);
  expect(after[0].zoom).toBe("1");
  expect(Math.abs(after[0].height - before[0].height)).toBeLessThan(1);
  expect(Math.abs(after[0].text - before[0].text)).toBeLessThan(1);
  // The document's block grew with it.
  expect(after[1].height).toBeGreaterThan(before[1].height * 1.2);
});

test("a full-width block runs from the page's left margin to its right one, at any text width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page);
  await settled(page);
  const near = (a: number, b: number) =>
    expect(Math.abs(a - b)).toBeLessThan(2);
  const check = async () => {
    const e = await edges(page);
    near(e.board.left, Math.min(e.page.left, e.text.left));
    near(e.board.right, Math.max(e.page.right, e.text.right));
    // The other keeps to the text.
    near(e.note.left, e.text.left);
    near(e.note.right, e.text.right);
    return e;
  };
  const wide = await check();
  expect(wide.board.right - wide.board.left).toBeGreaterThan(
    wide.text.right - wide.text.left + 200,
  );
  await emit(page, "menu-zoom-in");
  await settled(page);
  await check();
  // A narrow window: no wider than the text, which fills the pane.
  await page.setViewportSize({ width: 640, height: 800 });
  await settled(page);
  const narrow = await check();
  near(narrow.board.left, narrow.text.left);
  await page.setViewportSize({ width: 1400, height: 900 });
  await emit(page, "menu-toggle-zen-mode");
  await settled(page);
  await check();
});

test("a full-width block takes the editor's width with the text at Standard and Full", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  for (const contentWidth of ["standard", "full"]) {
    await open(page, { contentWidth });
    await settled(page);
    const e = await edges(page);
    expect(Math.abs(e.board.left - e.page.left)).toBeLessThan(2);
    expect(Math.abs(e.board.right - e.page.right)).toBeLessThan(2);
  }
});

test.describe("on a phone", () => {
  test.use(PHONE);

  test("a full-width block keeps to the screen, its margins kept", async ({
    page,
  }) => {
    await open(page);
    await settled(page);
    const e = await edges(page);
    expect(Math.abs(e.board.left - e.text.left)).toBeLessThan(2);
    expect(Math.abs(e.board.right - e.text.right)).toBeLessThan(2);
    expect(e.board.left).toBeGreaterThan(0);
    expect(e.board.right).toBeLessThan(390);
  });
});
