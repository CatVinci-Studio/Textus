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
 *  out again (deleteCompositionText), the commit inserted
 *  (insertFromComposition), then compositionend; older engines insert the
 *  commit after compositionend ("late"). */
function webkitCommit(page: Page, committed: string, late = false) {
  return page.evaluate(
    async ([selector, text, after]) => {
      const root = document.querySelector(selector)!;
      const fire = (event: Event) => root.dispatchEvent(event);
      const at = () => getSelection()!.getRangeAt(0);
      const tick = () => new Promise((done) => requestAnimationFrame(done));
      const end = () =>
        fire(
          new CompositionEvent("compositionend", { data: text, bubbles: true }),
        );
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
      if (after) end();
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
      if (!after) end();
    },
    [editor, committed, late] as const,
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

for (const late of [false, true]) {
  const when = late ? "after" : "before";
  test(`a bracket committed ${when} compositionend, as WebKit sends it, is paired once`, async ({
    page,
  }) => {
    await emptyDoc(page);
    await webkitCommit(page, "【", late);
    await expect(page.locator(`${editor} p`)).toHaveText("【】");
    await webkitCommit(page, "文", late);
    await expect(page.locator(`${editor} p`)).toHaveText("【文】");
    expect(await sourceOf(page)).toBe("【文】");
  });

  test(`straight quotes committed ${when} compositionend: two make two, four make four`, async ({
    page,
  }) => {
    await emptyDoc(page);
    await webkitCommit(page, '"', late);
    await expect(page.locator(`${editor} p`)).toHaveText('""');
    await webkitCommit(page, '"', late);
    await expect(page.locator(`${editor} p`)).toHaveText('""');
    await webkitCommit(page, '"', late);
    await webkitCommit(page, '"', late);
    await expect(page.locator(`${editor} p`)).toHaveText('""""');
    expect(await sourceOf(page)).toBe('""""');
  });
}

/** The caret put just outside the empty shell, in the page alone: where
 *  WebKitGTK composes, an empty inline element holding no text node. */
function caretBesideShell(page: Page) {
  return page.evaluate(async (selector) => {
    const p = document.querySelector(`${selector} p`)!;
    const shell = p.querySelector(".md-span")!;
    // Before its opening marks: the first place in the paragraph.
    getSelection()!.collapse(p, 0);
    if (!shell) throw new Error("no shell");
    await new Promise((done) => requestAnimationFrame(done));
  }, editor);
}

for (const late of [false, true]) {
  const when = late ? "after" : "before";
  for (const [typed, source] of [
    ["*", "*你好*"],
    ["**", "**你好**"],
  ])
    test(`text composed beside the shell ${typed} opens, committed ${when} compositionend, goes in it (#928)`, async ({
      page,
    }) => {
      await emptyDoc(page);
      await page.keyboard.type(typed);
      await caretBesideShell(page);
      await webkitCommit(page, "你好", late);
      // In it, the caret after the words: what is typed next joins them.
      await expect(page.locator(`${editor} .md-span`)).toHaveText("你好");
      await page.keyboard.type("x");
      await expect.poll(() => sourceOf(page)).toBe(source.replace("好", "好x"));
    });
}
