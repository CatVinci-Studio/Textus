import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, type Page } from "@playwright/test";
import { emit, settled } from "../../e2e/helpers";
import { hasPlugin, openPath, openWithPlugins } from "../../e2e/plugin-helpers";
import { pluginsCheckout } from "../../vite.dev-plugins";

// A plugin's block in a note through one zoom step and through a pinch:
// how often its frame's height changes, and how often and how far the
// text below it moves against the block's top, frame by frame, until it
// has been still a while. Asserts nothing about the numbers.

const BLOCKS: [plugin: string, fence: string][] = [
  ["catvinci.function-plot", "```function-plot\ny = x^2\n```"],
  [
    "catvinci.echarts",
    '```echarts\n{"xAxis":{"type":"category","data":["a","b","c"]},"yAxis":{"type":"value"},"series":[{"type":"bar","data":[1,3,2]}]}\n```',
  ],
  [
    "catvinci.database",
    "```base\nviews:\n  - type: table\n    name: Table\n```",
  ],
];

const permissions = (id: string): string[] =>
  JSON.parse(
    readFileSync(
      join(pluginsCheckout()!, "plugins", id, "textus-plugin.json"),
      "utf8",
    ),
  ).permissions ?? [];

/** Samples each frame from now until nothing has moved for `still`
 *  frames: the frame's heights and the text below's offset from it. */
function sample(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ heights: number; moves: number[] }>((done) => {
        const block = document.querySelector<HTMLElement>(
          '[data-active-tab="true"] .plugin-code-block',
        )!;
        const below = block.nextElementSibling as HTMLElement;
        const frame = block.querySelector("iframe")!;
        let height = frame.getBoundingClientRect().height;
        let gap =
          below.getBoundingClientRect().top - block.getBoundingClientRect().top;
        let heights = 0;
        const moves: number[] = [];
        let still = 0;
        let frames = 0;
        const tick = () => {
          const h = frame.getBoundingClientRect().height;
          const g =
            below.getBoundingClientRect().top -
            block.getBoundingClientRect().top;
          if (Math.abs(h - height) > 0.5) heights++;
          if (Math.abs(g - gap) > 0.5) moves.push(Math.round(g - gap));
          still =
            Math.abs(h - height) > 0.5 || Math.abs(g - gap) > 0.5
              ? 0
              : still + 1;
          height = h;
          gap = g;
          if (++frames > 240 || still > 30) done({ heights, moves });
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}

for (const [plugin, fence] of BLOCKS)
  test(`${plugin}'s block through a zoom step and a pinch`, async ({
    page,
  }, info) => {
    test.skip(!hasPlugin(plugin), "no plugins checkout");
    await openWithPlugins(page, {
      plugins: { [plugin]: permissions(plugin) },
      folder: {
        "/work/notes/a.md": `# A\n\nAbove.\n\n${fence}\n\nBelow.\n`,
        "/work/notes/One.md": "---\ndue: 2026-11-23\n---\n",
      },
    });
    await openPath(page, "/work/notes/a.md");
    await page
      .locator('[data-active-tab="true"] .plugin-code-block iframe')
      .waitFor();
    await settled(page);
    // Measured over: a chart's first draw and its debounced redraws.
    await page.waitForTimeout(1500);
    const step = sample(page);
    await emit(page, "menu-zoom-in");
    const zoomed = await step;
    // Measured over: the zoom's save after it rests (ZOOM_REST_MS).
    await page.waitForTimeout(800);
    // From the pinch's last step: its landing and what follows.
    await page.evaluate(async () => {
      const block = document.querySelector(
        '[data-active-tab="true"] .plugin-code-block',
      )!;
      const box = block.getBoundingClientRect();
      const at = { clientX: box.left + 40, clientY: box.top + 20 };
      const pinch = (type: string, scale: number) =>
        window.dispatchEvent(
          Object.assign(new Event(type, { cancelable: true }), at, { scale }),
        );
      window.__pinchEnd = () => pinch("gestureend", 1.3);
      pinch("gesturestart", 1);
      for (let i = 1; i <= 10; i++) {
        pinch("gesturechange", 1 + (i * 0.3) / 10);
        await new Promise((r) => requestAnimationFrame(r));
      }
    });
    const pinched = sample(page);
    await page.evaluate(() => window.__pinchEnd());
    const landed = await pinched;
    const line = `${plugin}: zoom step: ${zoomed.heights} height changes, text below moved ${JSON.stringify(zoomed.moves)}; pinch: ${landed.heights} height changes, text below moved ${JSON.stringify(landed.moves)}`;
    console.log(line);
    info.annotations.push({ type: "numbers", description: line });
  });
