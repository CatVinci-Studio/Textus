import { expect, type Page } from "@playwright/test";
import { emit, openApp, settled } from "../../e2e/helpers";
import { mixedDoc } from "../perf/large-docs";
import type { Gesture } from "./engine-gestures";

/**
 * What a window with a split does all day, each with heavy documents
 * open: two documents side by side (typing, scrolling, moving between
 * them, opening and closing the split, resizing the window, sitting
 * idle), one document in Source and Preview, and the AI streaming beside
 * one. `npm run bench:split`; `BENCH_DOC=mid` for the 200 KB documents
 * instead of the 2 MB ones.
 */

/** About 200 KB and 2 MB of the mixed document: headings, lists, tables,
 *  code, maths, pictures and diagrams. */
const BLOCKS = process.env.BENCH_DOC === "mid" ? 1300 : 13000;
const BODY = mixedDoc("zh", BLOCKS).markdown;
const LEFT = { path: "/bench/left.md", markdown: `# Left\n\n${BODY}` };
const RIGHT = { path: "/bench/right.md", markdown: `# Right\n\n${BODY}` };
/** A steady typist: about eight characters a second. */
const KEY_MS = 120;
const TYPED = "steady typing here ";
/** Past the editor's 200 ms report and the outline's settle. */
const REST_MS = 800;

export async function openSplitApp(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, {
    animations: true,
    settings: { language: "en", menuBarShown: false },
  });
}

/** Opens `doc` by a drop, as the user would, into the tab in front (an
 *  untouched draft gives way), and waits for its editor to show it. */
async function openDoc(page: Page, doc: { path: string; markdown: string }) {
  await page.evaluate(async ({ path, markdown }) => {
    const w = window;
    w.__devFiles = { ...(w.__devFiles as object), [path]: markdown };
    w.__devEmitTauriEvent("tauri://drag-drop", {
      paths: [path],
      position: { x: 0, y: 0 },
    });
    const first = markdown.split("\n")[0]!.replace(/^#+ /, "");
    await new Promise<void>((resolve) => {
      const look = () => {
        const shown = [
          ...document.querySelectorAll('[data-active-tab="true"]'),
        ].some((el) => el.textContent?.startsWith(first));
        if (shown) resolve();
        else requestAnimationFrame(look);
      };
      look();
    });
  }, doc);
  await settled(page);
}

async function splitRight(page: Page) {
  await emit(page, "menu-split-right");
  await expect(page.locator("section.island")).toHaveCount(2, {
    timeout: 60_000,
  });
  await settled(page);
}

/** Two documents side by side, the left one's caret placed in its text. */
async function twoDocuments(page: Page) {
  await openDoc(page, LEFT);
  await splitRight(page);
  await openDoc(page, RIGHT);
  await expect(page.locator("[data-pane] .ProseMirror")).toHaveCount(2);
}

const editorIn = (page: Page, pane: number) =>
  page.locator("[data-pane-id] .ProseMirror").nth(pane);

/** A click at the end of a paragraph near the top of `pane`'s editor. */
async function caretIn(page: Page, pane: number) {
  const p = editorIn(page, pane).locator(":scope > p").nth(3);
  const box = (await p.boundingBox())!;
  await page.mouse.click(box.x + box.width - 4, box.y + 6);
  await page.keyboard.press("End");
}

/** Types a phrase at a typist's pace and takes it out again. */
async function typeAndBack(page: Page) {
  await page.keyboard.type(TYPED, { delay: KEY_MS });
  // Tempo: a writer's pause after the last key.
  await page.waitForTimeout(REST_MS);
  for (let i = 0; i < TYPED.length; i++) {
    await page.keyboard.press("Backspace");
    // Tempo: a key at a time, as a writer deletes.
    await page.waitForTimeout(KEY_MS);
  }
  // Tempo: a writer's pause after the last key.
  await page.waitForTimeout(REST_MS);
}

/** The wheel over `selector`: a steady run down, then a flick up that
 *  slows the way a trackpad's momentum does. */
async function wheelOver(page: Page, selector: string) {
  const box = (await page.locator(selector).first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 40; i++) {
    await page.mouse.wheel(0, 100);
    // Tempo: a wheel's notch each frame, as a reader scrolls.
    await page.waitForTimeout(16);
  }
  for (let d = 240; d > 2; d *= 0.92) {
    await page.mouse.wheel(0, -d);
    // Tempo: a wheel's notch each frame, as a reader scrolls.
    await page.waitForTimeout(16);
  }
  await settled(page);
}

export const SPLIT_GESTURES: Gesture[] = [
  {
    // a. Typing in the left document while the right one shows its own.
    name: "split-type",
    setup: async (page) => {
      await twoDocuments(page);
      await caretIn(page, 0);
    },
    play: typeAndBack,
  },
  {
    // b. The right document scrolled fast while the left one has the caret.
    name: "split-scroll",
    setup: async (page) => {
      await twoDocuments(page);
      await caretIn(page, 0);
    },
    play: (page) => wheelOver(page, "[data-pane-id] .editor-scroll >> nth=1"),
  },
  {
    // c. A click in one document, then the other, and back.
    name: "split-focus",
    setup: twoDocuments,
    play: async (page) => {
      for (let i = 0; i < 3; i++) {
        await caretIn(page, 1);
        await settled(page);
        await caretIn(page, 0);
        await settled(page);
      }
    },
  },
  {
    // d. Split Right and closing the new island's tab (the last in it).
    name: "split-open-close",
    setup: async (page) => openDoc(page, LEFT),
    play: async (page) => {
      for (let i = 0; i < 2; i++) {
        await emit(page, "menu-split-right");
        await expect(page.locator("section.island")).toHaveCount(2);
        await settled(page);
        await emit(page, "menu-close-tab");
        await expect(page.locator("section.island")).toHaveCount(1);
        await settled(page);
      }
    },
  },
  {
    // d. The window narrowed and widened again with two documents in it.
    name: "split-window-resize",
    setup: twoDocuments,
    play: async (page) => {
      for (const [from, to] of [
        [1440, 1040],
        [1040, 1440],
      ] as const)
        for (let i = 1; i <= 20; i++)
          await page.setViewportSize({
            width: Math.round(from + ((to - from) * i) / 20),
            height: 900,
          });
      await settled(page);
    },
  },
  {
    // f. Nothing at all: what runs while the window sits with a split.
    name: "split-idle",
    setup: async (page) => {
      await twoDocuments(page);
      await caretIn(page, 0);
    },
    // Measured over: five seconds of the window sitting with a split.
    play: (page) => page.waitForTimeout(5000),
  },
  {
    // b. Typing in Source and Preview: the preview draws what changed.
    name: "preview-type",
    setup: async (page) => {
      await openDoc(page, LEFT);
      await emit(page, "menu-toggle-split-view");
      await expect(page.locator(".split-preview .ProseMirror")).toHaveCount(1, {
        timeout: 60_000,
      });
      await settled(page);
      const line = page.locator(".split-source .cm-line").nth(4);
      await line.click();
      await page.keyboard.press("End");
    },
    play: typeAndBack,
  },
  {
    // b. Scrolling the source; the preview follows.
    name: "preview-scroll",
    setup: async (page) => {
      await openDoc(page, LEFT);
      await emit(page, "menu-toggle-split-view");
      await expect(page.locator(".split-preview .ProseMirror")).toHaveCount(1, {
        timeout: 60_000,
      });
      await settled(page);
    },
    play: (page) => wheelOver(page, ".split-source .cm-scroller"),
  },
  {
    // e. The AI streams a reply beside a long document.
    name: "ai-stream",
    setup: async (page) => {
      await openDoc(page, LEFT);
      // Open: a page after the first in the same browser may already show
      // it, remembered.
      await settled(page);
      if (!(await page.locator(".ai-tab textarea").first().isVisible()))
        await emit(page, "menu-toggle-agent-panel");
      await expect(page.locator(".ai-tab textarea").first()).toBeVisible({
        timeout: 60_000,
      });
      await settled(page);
    },
    play: async (page) => {
      const box = page.locator(".ai-tab textarea").first();
      // The shim's reply repeats the message, three characters a tick.
      await box.fill(
        "Summarise this: " +
          "- a point about the **city** and `code`\n".repeat(10),
      );
      await box.press("Enter");
      await expect(page.locator(".ai-tab .agent-streaming")).toHaveCount(1);
      await expect(page.locator(".ai-tab .agent-streaming")).toHaveCount(0, {
        timeout: 30_000,
      });
    },
  },
];
