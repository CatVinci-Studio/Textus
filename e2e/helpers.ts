import { expect, type Page } from "@playwright/test";

/** A document exercising most of the content styling. */
export const SAMPLE_DOC = `# 老城区更新的几点思考

## 背景

城市更新不只是拆旧建新。在老城区，很多居民已经在这里生活了**几十年**，他们的记忆和街道连在一起，公式 $E=mc^2$ 只是一个例子。

这项研究在三个街区进行。我们花了整整两个月的时间，和住在这些街区里的居民进行了一对一的、比较深入的访谈。一共访谈了四十六位居民，内容涵盖了很多方面。

> 大多数受访者并不反对改造，他们真正担心的是临时安置和租金上涨。

| 序号 | 名称 | 数量 | 单价 | 金额 | 备注 | 状态 | 负责人 |
|---|---|---|---|---|---|---|---|
| 1 | 苹果 | 10 | 3.5 | 35 | 无 | 完成 | 张三 |
| 2 | 一个名字比较长的商品条目 | 200 | 12 | 2400 | 加急 | 进行中 | 李四 |

\`\`\`js
console.log("a fairly long first line of code to see whether the language label overlaps it");
\`\`\`

## 结论

- 先听取居民意见
- 再制定方案
`;

const touch = (device: string, width: number, height: number) => ({
  userAgent: `Mozilla/5.0 (${device}; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148`,
  viewport: { width, height },
  hasTouch: true,
  isMobile: true,
});
/** `test.use(PHONE)`: an iPhone, which takes the phone's layout. */
export const PHONE = touch("iPhone", 390, 844);
/** `test.use(TABLET)`: an iPad upright, the desktop's layout by touch. */
export const TABLET = touch("iPad", 768, 1024);

/** Whether the page runs on a Mac: Mod is ⌘ there, and keys read so. */
export const MAC = process.platform === "darwin";

/** Opens the app with onboarding done and the given extra localStorage,
 *  and makes rendering deterministic (no animations, no blinking caret).
 *  `animations: true` leaves the motion on, for the specs that test it. */
export async function openApp(
  page: Page,
  options: {
    storage?: Record<string, string>;
    settings?: Record<string, unknown>;
    colorScheme?: "light" | "dark";
    animations?: boolean;
    /** What shows once the window is ready; an editor by default. */
    ready?: string;
  } = {},
) {
  await page.emulateMedia({ colorScheme: options.colorScheme ?? "light" });
  await page.addInitScript(
    ({ settings, storage }) => {
      // Not in the iframe an imported theme is sampled in: rewriting the settings
      // there fires a storage event that reverts the import.
      if (window.top !== window) return;
      localStorage.setItem(
        "catvinci-settings",
        JSON.stringify({
          language: "zh",
          languageChosen: true,
          onboardingShown: true,
          ...settings,
        }),
      );
      for (const [key, value] of Object.entries(storage)) {
        localStorage.setItem(key, value);
      }
    },
    { settings: options.settings ?? {}, storage: options.storage ?? {} },
  );
  // A second open in the same tab starts afresh: the tabs a reload keeps
  // (reload-tabs.ts) belong to the page the test is leaving.
  // The app writes them as the page goes too: a listener added after its
  // own clears them last.
  if (page.url().startsWith("http"))
    await page.evaluate(() => {
      sessionStorage.clear();
      addEventListener("pagehide", () => sessionStorage.clear());
    });
  await page.goto("/");
  if (!options.animations)
    await page.addStyleTag({
      content:
        "*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }",
    });
  await page.waitForSelector(
    options.ready ?? '[data-active-tab="true"] .ProseMirror',
  );
}

/** Puts markdown into the active editor the way a paste does. */
export async function pasteMarkdown(page: Page, markdown: string) {
  // The paste may land a moment later: wait until the document changed.
  await page.evaluate(async (md) => {
    const target = document.querySelector<HTMLElement>(
      '[data-active-tab="true"] .ProseMirror',
    )!;
    const before = target.innerHTML;
    target.focus();
    const data = new DataTransfer();
    data.setData("text/plain", md);
    target.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
    const end = performance.now() + 3000;
    while (target.innerHTML === before && performance.now() < end)
      await new Promise((frame) => requestAnimationFrame(frame));
  }, markdown);
  await settled(page);
}

/** Answers a backend command with a canned value. */
export async function mockInvoke(page: Page, results: Record<string, unknown>) {
  await page.evaluate((r) => {
    window.__devInvokeResults = r;
  }, results);
}

/** Sends a backend event, as a menu item or the OS would. */
export function emit(page: Page, name: string, payload?: unknown) {
  return page.evaluate(([n, p]) => window.__devEmitTauriEvent(n as string, p), [
    name,
    payload,
  ] as const);
}

/** Waits until nothing moves: no animation running, the window's frame
 *  clock at rest (it slides the islands, the sidebar and the tabs by
 *  writing their styles each frame, which no animation lists) and every
 *  scroll position the same for a few frames or a quarter second (at most
 *  3 s). In place of a fixed pause before checking where things came to
 *  rest. */
export function settled(page: Page) {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const positions = () =>
          [document.scrollingElement, ...document.querySelectorAll("*")]
            .filter(
              (el): el is Element =>
                !!el && (el.scrollTop !== 0 || el.scrollLeft !== 0),
            )
            .map((el) => `${el.scrollTop},${el.scrollLeft}`)
            .join(";");
        const clock = window.__devFrameMoving;
        const running = () =>
          !!clock?.() ||
          document
            .getAnimations()
            .some(
              (a) =>
                a.playState === "running" &&
                a.effect?.getTiming().iterations !== Infinity,
            );
        const end = performance.now() + 3000;
        let last = positions();
        let still = 0;
        let since = performance.now();
        const tick = () => {
          const now = positions();
          const at = performance.now();
          if (now === last && !running()) still++;
          else {
            still = 0;
            since = at;
          }
          last = now;
          // Four still frames; where a frame is slow (Linux WebKit draws
          // one in up to half a second), two over a quarter second.
          if (still >= 4 || (still >= 2 && at - since >= 250) || at > end)
            resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}

/** One of the app's product timings (src/platform/utils/timing.ts), by name: what
 *  a test moves page.clock on by. */
export function timing(page: Page, name: string): Promise<number> {
  return page.evaluate((name) => window.__devTiming![name], name);
}

/** The page has drawn its next frame. */
export function nextFrame(page: Page) {
  return page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => done())),
  );
}

/** A drag's pointer has rested on a place long enough to take it (the
 *  drop's dwell run out: drop-intent.ts) and the room it opens has stopped
 *  moving. */
export async function restedOn(page: Page) {
  await page.waitForFunction(
    () => !(window as { __devDwelling?: () => boolean }).__devDwelling?.(),
  );
  await settled(page);
}

export const HOME = process.platform === "darwin" ? "Meta+ArrowLeft" : "Home";
export const END = process.platform === "darwin" ? "Meta+ArrowRight" : "End";

/** The raw Markdown source mode is showing, one `.cm-line` per line. Short
 *  documents are fully rendered; CodeMirror only draws lines near the viewport
 *  in a long one. */
export async function sourceValue(
  page: Page,
  root = '[data-active-tab="true"]',
): Promise<string> {
  return (
    await page.locator(`${root} .source-view .cm-line`).allTextContents()
  ).join("\n");
}

/** The active document's Markdown, read from source mode (and back). */
export async function sourceOf(page: Page): Promise<string> {
  const source = page.locator(
    '[data-active-tab="true"] .source-view .cm-content',
  );
  await emit(page, "menu-toggle-source-mode");
  await expect(source).toBeAttached();
  const value = await sourceValue(page);
  await emit(page, "menu-toggle-source-mode");
  await expect(source).toHaveCount(0);
  return value.trim();
}

/** Has ProseMirror read the selection a click or a key made. It reads it
 *  on the selectionchange that follows, which in WebKit the next key sent
 *  at once can overtake; and 20ms after it hears the editor focused it puts
 *  its own caret back, undoing a key pressed before - on a busy machine the
 *  focus comes late. So: focused, past that, the read done now (dev-only
 *  view, see enclosure.ts), and a frame for what it draws. */
export async function selectionRead(page: Page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        // cast: `focused` and `domObserver` are prosemirror-view internals.
        const view = window.__pmView as unknown as
          | {
              focused: boolean;
              dom: HTMLElement;
              domObserver: { flush(): void };
            }
          | undefined;
        // Waits out: prosemirror-view puts its own selection back 20 ms
        // after a focus, with no event to wait for.
        const settle = () =>
          setTimeout(() => {
            view?.domObserver.flush();
            requestAnimationFrame(resolve);
          }, 30);
        if (!view || view.focused) settle();
        else {
          view.dom.addEventListener("focus", settle, { once: true });
          // Never focused (a key aimed elsewhere): on anyway.
          setTimeout(settle, 1000);
        }
      }),
  );
}

/** The dev shim's disk (`__devFs`): each file's path and text. */
export function devDisk(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => window.__devFs ?? {});
}

/** The dev shim's files' paths, sorted. */
export async function devPaths(page: Page): Promise<string[]> {
  return Object.keys(await devDisk(page)).sort();
}

/** The app on a disk of `files`, with `folder` opened as the window's
 *  folder (File › Open Folder…), in English. */
export async function openTreeFolder(
  page: Page,
  folder: string,
  files: Record<string, string>,
) {
  await page.addInitScript(
    ({ folder, files }) => {
      const w = window;
      w.__devFs = files;
      w.__devPickFolder = folder;
    },
    { folder, files },
  );
  await openApp(page, { settings: { language: "en" } });
  await emit(page, "menu-open-folder");
}

/** The file tree's row whose name holds `name`. */
export const treeRow = (page: Page, name: string) =>
  page.locator(".tree-row", { hasText: name });

/** The file tree's row of exactly `path`. */
export const treeRowAt = (page: Page, path: string) =>
  page.locator(`.tree-row[data-path="${path}"]`);
