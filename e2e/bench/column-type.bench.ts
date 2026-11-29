import { mkdirSync, writeFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";
import { preview, type PreviewServer } from "vite";
import { emit, openApp, settled } from "../helpers";
import { mixedDoc } from "../perf/large-docs";

/**
 * The document's type and look at a sweep of window widths, settings and
 * layouts, written as screenshots and computed sizes into BENCH_OUT - run
 * on two builds (BENCH_DIST) and compared, to show a change to how the
 * column is measured draws exactly what it drew. `BENCH_ENGINE=webkit`.
 * Not CI.
 */

const DIST = process.env.BENCH_DIST ?? "node_modules/.cache/engine-bench-dist";
const OUT = process.env.BENCH_OUT ?? "test-results/column-type";
const PORT = Number(process.env.BENCH_PORT ?? 1469);
const ENGINE = (process.env.BENCH_ENGINE ?? "chromium") as
  "chromium" | "webkit";
const WIDTHS = [480, 760, 1024, 1280, 1600, 2000];
// With what is wider than any column: a long table row, an unbroken word,
// a long code line.
const WIDE = [
  `| ${Array.from({ length: 12 }, (_, i) => `heading${i}`).join(" | ")} |`,
  `|${"---|".repeat(12)}`,
  `| ${Array.from({ length: 12 }, () => "averyveryverylongcellvalue").join(" | ")} |`,
  "",
  `https://example.com/${"x".repeat(300)}`,
  "",
  "```js",
  `const line = "${"y".repeat(300)}";`,
  "```",
].join("\n");
const LONG_MATH = `$${Array.from({ length: 22 }, (_, i) => `x_{${i}}`).join(" + ")}$`;
const DOC = `Formula: ${LONG_MATH} ends.\n\n${WIDE}\n\n${mixedDoc("en", 40).markdown}\n\nAn inline $a^2+b^2=c^2$ formula.\n`;

test.use({
  ...(ENGINE === "webkit"
    ? devices["Desktop Safari"]
    : devices["Desktop Chrome"]),
  browserName: ENGINE,
  baseURL: `http://localhost:${PORT}`,
  deviceScaleFactor: 1,
});

let server: PreviewServer | null = null;
test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  server = await preview({
    configFile: false,
    logLevel: "warn",
    build: { outDir: DIST },
    preview: { port: PORT, strictPort: true },
  });
});
test.afterAll(async () => {
  await server?.close();
});

async function open(page: Page, settings: Record<string, unknown>) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page, {
    settings: { language: "en", menuBarShown: false, ...settings },
  });
  await page.evaluate(async (markdown) => {
    const w = window as unknown as Record<string, unknown> & {
      __devEmitTauriEvent: (name: string, payload: unknown) => void;
    };
    w.__devFiles = { "/t/doc.md": markdown };
    w.__devEmitTauriEvent("tauri://drag-drop", {
      paths: ["/t/doc.md"],
      position: { x: 0, y: 0 },
    });
  }, DOC);
  await expect(
    page.locator('[data-active-tab="true"] .ProseMirror table').first(),
  ).toBeVisible();
  await page.waitForTimeout(800);
}

/** Each part's computed type, as text to compare. */
const sizes = (page: Page) =>
  page.evaluate(() => {
    const pick = (sel: string) => {
      const el = document.querySelector(`[data-active-tab="true"] ${sel}`);
      return el ? getComputedStyle(el).fontSize : "-";
    };
    return [".milkdown", "#write", ".ProseMirror p", ".ProseMirror h1"]
      .map((s) => `${s}=${pick(s)}`)
      .join(" ");
  });

const CASES: [
  string,
  Record<string, unknown>,
  (page: Page) => Promise<void>,
][] = [
  ["default", {}, async () => {}],
  ["standard", { contentWidth: "standard" }, async () => {}],
  ["full", { contentWidth: "full" }, async () => {}],
  ["typewriter", { typewriterMode: true }, async () => {}],
  ["indent", { firstLineIndent: true }, async () => {}],
  [
    "ui-large",
    { uiSizeFollowsSystem: false, uiTextScale: 1.5 },
    async () => {},
  ],
  [
    "zoom",
    {},
    async (page) => {
      for (let i = 0; i < 3; i++) await emit(page, "menu-zoom-in");
    },
  ],
];

for (const [name, settings, setup] of CASES)
  test(name, async ({ page }) => {
    test.setTimeout(300_000);
    await open(page, settings);
    await setup(page);
    const lines: string[] = [];
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(300);
      await settled(page);
      lines.push(`${width} ${await sizes(page)}`);
      await page
        .locator('[data-active-tab="true"] .editor-scroll')
        .screenshot({ path: `${OUT}/${ENGINE}-${name}-${width}.png` });
    }
    // Printing the window (PDF on Windows and Linux).
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ media: "print" });
    await page.waitForTimeout(300);
    lines.push(`print ${await sizes(page)}`);
    await page.emulateMedia({ media: "screen" });
    writeFileSync(`${OUT}/${ENGINE}-${name}.txt`, lines.join("\n") + "\n");
  });

test("split", async ({ page }) => {
  test.setTimeout(300_000);
  await open(page, {});
  await emit(page, "menu-split-right");
  await expect(page.locator("section.island")).toHaveCount(2);
  const lines: string[] = [];
  for (const width of WIDTHS.slice(1)) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(300);
    await settled(page);
    lines.push(`${width} ${await sizes(page)}`);
    await page.screenshot({ path: `${OUT}/${ENGINE}-split-${width}.png` });
  }
  writeFileSync(`${OUT}/${ENGINE}-split.txt`, lines.join("\n") + "\n");
});

for (const [name, device] of [
  ["phone", { width: 390, height: 844 }],
  ["tablet", { width: 768, height: 1024 }],
] as const)
  test(name, async ({ browser }) => {
    test.setTimeout(300_000);
    const context = await browser.newContext({
      viewport: device,
      hasTouch: true,
      isMobile: ENGINE === "chromium",
      userAgent: `Mozilla/5.0 (${name === "phone" ? "iPhone" : "iPad"}; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148`,
      baseURL: `http://localhost:${PORT}`,
    });
    const page = await context.newPage();
    await openApp(page, { settings: { language: "en" } });
    await page.evaluate(async (markdown) => {
      const w = window as unknown as Record<string, unknown> & {
        __devEmitTauriEvent: (name: string, payload: unknown) => void;
      };
      w.__devFiles = { "/t/doc.md": markdown };
      w.__devEmitTauriEvent("tauri://drag-drop", {
        paths: ["/t/doc.md"],
        position: { x: 0, y: 0 },
      });
    }, DOC);
    await page.waitForTimeout(1500);
    await settled(page);
    writeFileSync(`${OUT}/${ENGINE}-${name}.txt`, `${await sizes(page)}\n`);
    await page.screenshot({ path: `${OUT}/${ENGINE}-${name}.png` });
    await context.close();
  });

test("math-preview", async ({ page }) => {
  test.setTimeout(300_000);
  await open(page, {});
  const lines: string[] = [];
  for (const zoomed of [false, true]) {
    if (zoomed) for (let i = 0; i < 3; i++) await emit(page, "menu-zoom-in");
    for (const width of [760, 1280, 2000]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(300);
      // Drawn, not its source while KaTeX loads.
      await expect(
        page
          .locator('[data-active-tab="true"] .math-inline-rendered .katex')
          .first(),
      ).toBeVisible();
      // A press on the formula's first glyphs, as a reader's.
      const at = await page
        .locator('[data-active-tab="true"] .math-inline-rendered')
        .first()
        .evaluate((el) => {
          const r = el.getClientRects()[0]!;
          return { x: r.x + 4, y: r.y + r.height / 2 };
        });
      await page.mouse.click(at.x, at.y);
      const box = page.locator(
        '[data-active-tab="true"] .math-float-preview:not([hidden])',
      );
      await expect(box).toBeVisible();
      await page.waitForTimeout(300);
      // Resized while open: it follows the column.
      await page.setViewportSize({ width: width - 100, height: 800 });
      await page.waitForTimeout(300);
      const w = await box.evaluate((el) => el.getBoundingClientRect().width);
      lines.push(`${zoomed ? "zoom" : "1"} ${width - 100} ${w.toFixed(3)}`);
      await page.keyboard.press("Escape");
      await page
        .locator('[data-active-tab="true"] h1')
        .first()
        .click({ timeout: 5000 });
    }
  }
  writeFileSync(`${OUT}/${ENGINE}-math.txt`, lines.join("\n") + "\n");
});
