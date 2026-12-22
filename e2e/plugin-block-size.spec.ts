import { expect, test, type Page } from "@playwright/test";
import { emit, openApp, PHONE, settled } from "./helpers";
import { openPath } from "./plugin-helpers";

// A block whose manifest asks for `zoom: "fixed"` is drawn at the
// interface's size whatever the document's zoom and text size; one that
// asks for `width: "full"` is as wide as the text the chosen content
// width gives at 100%, whatever the zoom, and never narrower than the
// text. A block that asks neither stays the document's.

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

/** Settings › content width, as the Settings page writes it. */
async function setContentWidth(page: Page, contentWidth: string) {
  await page.evaluate((contentWidth) => {
    const key = "catvinci-settings";
    const next = JSON.stringify({
      ...JSON.parse(localStorage.getItem(key) ?? "{}"),
      contentWidth,
    });
    localStorage.setItem(key, next);
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: next }));
  }, contentWidth);
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.dataset.contentWidth ?? "auto",
      ),
    )
    .toBe(contentWidth);
  await settled(page);
}

/** The text's and the full block's widths, and how far their centres
 *  are apart. */
const widths = async (page: Page) => {
  const e = await edges(page);
  return {
    text: e.text.right - e.text.left,
    board: e.board.right - e.board.left,
    off: Math.abs(
      (e.board.left + e.board.right) / 2 - (e.text.left + e.text.right) / 2,
    ),
  };
};

const MODES = ["auto", "standard", "full"] as const;

/** The text's width each content width gives at 100%: what a full block
 *  is, whatever the zoom - never narrower than the text it sits in. */
async function textAtOne(page: Page) {
  await emit(page, "menu-zoom-reset");
  const at: Record<string, number> = {};
  for (const mode of MODES) {
    await setContentWidth(page, mode);
    at[mode] = (await widths(page)).text;
  }
  return at;
}

async function zoomTo(page: Page, steps: number) {
  await emit(page, "menu-zoom-reset");
  for (let i = 0; i < Math.abs(steps); i++)
    await emit(page, steps > 0 ? "menu-zoom-in" : "menu-zoom-out");
  await settled(page);
}

const near = (a: number, b: number, what: string) =>
  expect(Math.abs(a - b), `${what}: ${a} vs ${b}`).toBeLessThan(2);

test("a full-width block is the chosen content width's text at 100%, centred on the text, at any zoom", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page);
  const one = await textAtOne(page);
  // Each width its own: standard and auto narrower than the editor.
  expect(one.standard).toBeLessThan(one.full - 200);
  expect(one.auto).toBeLessThan(one.full - 200);
  // 0.8 (two steps down), 1, 1.5 (three up).
  for (const [steps, zoom] of [
    [-2, 0.8],
    [0, 1],
    [3, 1.5],
  ] as const)
    for (const mode of MODES) {
      await setContentWidth(page, mode);
      await zoomTo(page, steps);
      const w = await widths(page);
      const what = `${mode} at ${zoom}`;
      near(w.board, Math.max(one[mode], w.text), what);
      near(w.off, 0, what);
    }
});

test("a full-width block follows content width back from Full, after a zoom and a resize", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page);
  const one = await textAtOne(page);
  await setContentWidth(page, "full");
  await zoomTo(page, 3);
  near((await widths(page)).board, one.full, "full at 1.5");
  for (const mode of ["auto", "standard"] as const) {
    await setContentWidth(page, mode);
    const w = await widths(page);
    near(w.board, Math.max(one[mode], w.text), `${mode} after full`);
  }
  // Its px aren't the zoom's: Cmd - leaves it as wide.
  await zoomTo(page, -2);
  near((await widths(page)).board, one.standard, "standard at 0.8");
  // A narrower window: the 100% text there.
  await page.setViewportSize({ width: 1000, height: 900 });
  await emit(page, "menu-zoom-reset");
  await settled(page);
  const narrow = (await widths(page)).text;
  await zoomTo(page, -2);
  near((await widths(page)).board, narrow, "standard, narrow, at 0.8");
  await setContentWidth(page, "full");
  await setContentWidth(page, "auto");
  await emit(page, "menu-zoom-reset");
  await settled(page);
  near((await widths(page)).board, (await widths(page)).text, "auto at 1");
});

test("a full-width block keeps to the text in a narrow window, and in zen mode is the content width's", async ({
  page,
}) => {
  await page.setViewportSize({ width: 640, height: 800 });
  await open(page);
  await settled(page);
  let w = await widths(page);
  near(w.board, w.text, "narrow");
  await page.setViewportSize({ width: 1400, height: 900 });
  await emit(page, "menu-toggle-zen-mode");
  await settled(page);
  w = await widths(page);
  near(w.board, w.text, "zen at 1");
  near(w.off, 0, "zen at 1");
  // The other block keeps to the text.
  const e = await edges(page);
  near(e.note.left, e.text.left, "note");
  near(e.note.right, e.text.right, "note");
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
