import { expect, test, type Page } from "@playwright/test";
import { openApp, sourceOf } from "./helpers";

// What reacts to an input method's commit (a bracket's partner, a task box)
// acts once the commit is read in, whichever order the engine sends it in.

const editor = '[data-active-tab="true"] .ProseMirror';

async function emptyDoc(page: Page) {
  await openApp(page, { settings: { language: "zh-CN" } });
  await page.locator(editor).click();
}

/** A composition as WebKit sends it, played into the page: the preedit in,
 *  out again (deleteCompositionText), compositionend, then the commit
 *  inserted (insertFromComposition). */
function webkitCommit(page: Page, committed: string) {
  return page.evaluate(
    async ([selector, text]) => {
      const root = document.querySelector(selector)!;
      const fire = (event: Event) => root.dispatchEvent(event);
      const at = () => getSelection()!.getRangeAt(0);
      const tick = () => new Promise((done) => requestAnimationFrame(done));
      fire(new CompositionEvent("compositionstart", { bubbles: true }));
      const preedit = document.createTextNode(text);
      at().insertNode(preedit);
      getSelection()!.collapse(preedit, text.length);
      await tick();
      preedit.remove();
      fire(
        new InputEvent("input", {
          inputType: "deleteCompositionText",
          bubbles: true,
        }),
      );
      fire(
        new CompositionEvent("compositionend", { data: text, bubbles: true }),
      );
      const commit = document.createTextNode(text);
      at().insertNode(commit);
      getSelection()!.collapse(commit, text.length);
      fire(
        new InputEvent("input", {
          inputType: "insertFromComposition",
          data: text,
          bubbles: true,
        }),
      );
    },
    [editor, committed] as const,
  );
}

test("a bracket committed by pinyin gets its partner, the caret between (Chromium)", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "a real composition needs CDP");
  await emptyDoc(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", {
    text: "（",
    selectionStart: 1,
    selectionEnd: 1,
  });
  await cdp.send("Input.insertText", { text: "（" });
  await expect(page.locator(`${editor} p`)).toHaveText("（）");
  await cdp.send("Input.imeSetComposition", {
    text: "ni",
    selectionStart: 2,
    selectionEnd: 2,
  });
  await cdp.send("Input.insertText", { text: "你" });
  await expect(page.locator(`${editor} p`)).toHaveText("（你）");
  expect(await sourceOf(page)).toBe("（你）");
});

test("a bracket committed after compositionend, as WebKit sends it, is paired once", async ({
  page,
}) => {
  await emptyDoc(page);
  await webkitCommit(page, "【");
  await expect(page.locator(`${editor} p`)).toHaveText("【】");
  await webkitCommit(page, "文");
  await expect(page.locator(`${editor} p`)).toHaveText("【文】");
  expect(await sourceOf(page)).toBe("【文】");
});
