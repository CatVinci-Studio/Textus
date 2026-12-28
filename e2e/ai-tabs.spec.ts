import { expect, test, type Page } from "@playwright/test";
import {
  emit,
  mockInvoke,
  openApp,
  pasteMarkdown,
  restedOn,
  settled,
} from "./helpers";
import { openPath } from "./plugin-helpers";

// Textus AI's conversations are tabs: the AI button opens one in an island
// of its own on the right; they drag like any tab; the button collapses
// them only from an island of AI tabs alone.

const tabs = (page: Page) => page.locator(".tab-pill");
const islands = (page: Page) => page.locator(".main-pane > section.island");
const conversation = (page: Page) =>
  page.locator(".ai-tab .agent-panel-mount > *");

async function open(page: Page) {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false } });
  await pasteMarkdown(page, "# 第三章\n\n雨下到第三天。");
}

const aiButton = (page: Page) =>
  page.getByRole("button", { name: "Textus AI" }).first();

test("the AI button opens a conversation tab in an island on the right", async ({
  page,
}) => {
  await open(page);
  await aiButton(page).click();
  await expect(tabs(page)).toHaveText(["未命名", "Textus AI"]);
  await expect(islands(page)).toHaveCount(2);
  await expect(conversation(page)).toHaveCount(1);
  const [doc, ai] = await Promise.all(
    [tabs(page).first(), tabs(page).last()].map((t) => t.boundingBox()),
  );
  expect(ai!.x).toBeGreaterThan(doc!.x + doc!.width);
});

test("a conversation keeps its turns when the document in front is closed and another opened", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false } });
  await aiButton(page).click();
  const box = page.locator(".ai-tab textarea").first();
  await box.fill("第三章写了什么？");
  await box.press("Enter");
  const turns = page.locator(".ai-tab .inline-chat-messages");
  const kept = async () => {
    await expect(turns).toContainText("第三章写了什么？");
    await expect(turns).toContainText("Canned dev-shim reply to:");
  };
  await kept();
  await expect(page.locator(".ai-tab .agent-streaming")).toHaveCount(0);
  // The window's own, not the document's: closing the document keeps it.
  const doc = tabs(page).filter({ hasText: "未命名" });
  await doc.hover();
  await doc.locator(".tab-pill-close").click();
  await expect(tabs(page)).toHaveText(["Textus AI"]);
  await kept();
  await emit(page, "menu-new-file");
  await expect(doc).toHaveCount(1);
  await kept();
  // With no document, the island's own menu still starts a new one.
  await doc.hover();
  await doc.locator(".tab-pill-close").click();
  await expect(tabs(page)).toHaveText(["Textus AI"]);
  const paper = await page.locator(".ai-tab").boundingBox();
  await page.mouse.click(paper!.x + paper!.width / 2, paper!.y + 40, {
    button: "right",
  });
  await page.getByRole("menuitem", { name: "新对话" }).click();
  await expect(turns).not.toContainText("第三章写了什么？");
});

test("hiding the AI with the last document closed shows the start page, not an empty window", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__devFs = {
      "/w/a.md": "# A\n",
    };
  });
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false } });
  await openPath(page, "/w/a.md");
  await aiButton(page).click();
  await expect(tabs(page)).toHaveText(["a.md", "Textus AI"]);
  // The document goes; the conversation stays.
  const doc = tabs(page).filter({ hasText: "a.md" });
  await doc.hover();
  await doc.locator(".tab-pill-close").click();
  await expect(tabs(page)).toHaveText(["Textus AI"]);
  // The AI's tabs were the window's last: put away, they leave the start
  // page, not a window with no tab in use (which took the whole window down).
  await page.keyboard.press("ControlOrMeta+Shift+KeyL");
  await expect(tabs(page)).toHaveText(["起始页"]);
  await expect(page.locator(".start-page")).toBeVisible();
  await expect(page.locator(".app-error")).toHaveCount(0);
});

test("messages sent during a reply wait their turn; a failure holds them until the user goes on", async ({
  page,
}) => {
  await openApp(page, { settings: { menuBarShown: false } });
  await aiButton(page).click();
  const box = page.locator(".ai-tab textarea").first();
  const turns = page.locator(".ai-tab .inline-chat-messages");
  const queue = page.locator(".ai-tab .chat-queue");
  await box.fill("a long first question for the reply to take a while");
  await box.press("Enter");
  await box.fill("please fail");
  await box.press("Enter");
  await box.fill("third");
  await box.press("Enter");
  await expect(queue.getByRole("listitem")).toHaveCount(2);
  // The second fails: the third waits, and says why.
  await expect(queue.locator(".chat-queue-text")).toHaveText(["third"]);
  await expect(queue.locator(".inline-chat-action")).toBeVisible();
  // The failed reply over and the window at rest: nothing went on.
  await expect(page.locator(".ai-tab .agent-streaming")).toHaveCount(0);
  await settled(page);
  await expect(turns).not.toContainText("third");
  // Going on sends it.
  await queue.locator(".inline-chat-action").click();
  await expect(queue).toHaveCount(0);
  await expect(turns).toContainText("third");
  await expect(page.locator(".ai-tab .agent-streaming")).toHaveCount(0);
  // A later failure with the same words holds the queue again.
  await box.fill("another long question for the reply to take a while");
  await box.press("Enter");
  await box.fill("fail again");
  await box.press("Enter");
  await box.fill("fourth");
  await box.press("Enter");
  await expect(queue.locator(".chat-queue-text")).toHaveText(["fourth"]);
  await expect(queue.locator(".inline-chat-action")).toBeVisible();
  // The failed reply over and the window at rest: nothing went on.
  await expect(page.locator(".ai-tab .agent-streaming")).toHaveCount(0);
  await settled(page);
  await expect(turns).not.toContainText("fourth");
  // Going on, then two more wait behind it; one is sent now, into the
  // reply running, and the other keeps its place. The reply is held
  // running meanwhile: "fourth"'s reply took a third of a second, and a
  // slow runner's steps outlasted it and the next, so nothing was left
  // to send now.
  await page.evaluate(() => {
    window.__devReplyHeld = true;
  });
  await queue.locator(".inline-chat-action").click();
  await box.fill("one more question");
  await box.press("Enter");
  await box.fill("mind the tone");
  await box.press("Enter");
  await queue.getByRole("button", { name: "现在发: mind the tone" }).click();
  await expect(turns).toContainText("mind the tone");
  await expect(queue.locator(".chat-queue-text")).toHaveText([
    "one more question",
  ]);
  await page.evaluate(() => {
    window.__devReplyHeld = false;
  });
  await expect(queue).toHaveCount(0);
  // Sent in that order.
  await expect(turns).toContainText(/mind the tone[\s\S]*one more question/);
});

test("a message sent now that the reply can't take stops it and goes next", async ({
  page,
}) => {
  await openApp(page, { settings: { menuBarShown: false } });
  await mockInvoke(page, { ai_steer: false, ai_cancel: null });
  await aiButton(page).click();
  const box = page.locator(".ai-tab textarea").first();
  const turns = page.locator(".ai-tab .inline-chat-messages");
  const queue = page.locator(".ai-tab .chat-queue");
  await box.fill(
    "a long first question for the reply to take a while, and longer still so that it is stopped well before its end",
  );
  await box.press("Enter");
  await box.fill("mind the tone");
  await box.press("Enter");
  await queue.getByRole("button", { name: "现在发: mind the tone" }).click();
  await expect(queue).toHaveCount(0);
  await expect(turns).toContainText("mind the tone");
  await expect(page.locator(".ai-tab .agent-streaming")).toHaveCount(0);
  const cancels = await page.evaluate(
    () =>
      (window.__devInvokeCalls ?? []).filter((call) => call.cmd === "ai_cancel")
        .length,
  );
  expect(cancels).toBe(1);
});

test("Stop during a reply gives what waited back to the box", async ({
  page,
}) => {
  await openApp(page, { settings: { menuBarShown: false } });
  await aiButton(page).click();
  const box = page.locator(".ai-tab textarea").first();
  const queue = page.locator(".ai-tab .chat-queue");
  await box.fill(
    "a long first question for the reply to take a while, and longer still so that it is stopped well before its end",
  );
  await box.press("Enter");
  await box.fill("second");
  await box.press("Enter");
  await box.fill("third");
  await box.press("Enter");
  await expect(queue.getByRole("listitem")).toHaveCount(2);
  await page.locator(".ai-tab .inline-chat-send").click();
  await expect(queue).toHaveCount(0);
  await expect(box).toHaveValue("second\n\nthird");
  await expect(page.locator(".ai-tab .agent-streaming")).toHaveCount(0);
});

test("pressed again in front of its own island, it collapses; again, it comes back", async ({
  page,
}) => {
  await open(page);
  await aiButton(page).click();
  await expect(conversation(page)).toHaveCount(1);
  await aiButton(page).click();
  await expect(tabs(page)).toHaveText(["未命名"]);
  await expect(islands(page)).toHaveCount(1);
  // The document is the tab in use again: the keys go to it.
  await expect(
    page.locator('[data-active-tab="true"] .ProseMirror'),
  ).toBeVisible();
  await aiButton(page).click();
  await expect(tabs(page)).toHaveText(["未命名", "Textus AI"]);
  await expect(conversation(page)).toHaveCount(1);
});

test("dragged into the document's island, it stays there and the button leaves it", async ({
  page,
}) => {
  await open(page);
  await aiButton(page).click();
  await expect(islands(page)).toHaveCount(2);
  const a = (await tabs(page).last().boundingBox())!;
  const d = (await tabs(page).first().boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x - 100, a.y + 200, { steps: 10 });
  await page.mouse.move(d.x + d.width + 20, d.y + d.height / 2, {
    steps: 20,
  });
  // The room opens before the drop takes it.
  await restedOn(page);
  await page.mouse.up();
  await expect(islands(page)).toHaveCount(1);
  await expect(tabs(page)).toHaveText(["未命名", "Textus AI"]);
  await expect(conversation(page)).toHaveCount(1);
  // In front of an island it shares: the button does nothing.
  await aiButton(page).click();
  await expect(tabs(page)).toHaveText(["未命名", "Textus AI"]);
});

test("Zen shows the tab in use alone, and the split comes back after", async ({
  page,
}) => {
  await open(page);
  await aiButton(page).click();
  await expect(islands(page)).toHaveCount(2);
  // The AI's island in place before the document is clicked.
  await settled(page);
  await page.locator(".ProseMirror").first().click();
  // The document's island is the one in use before Zen picks it.
  await expect(
    page.locator('[data-active-tab="true"] .ProseMirror'),
  ).toHaveCount(1);
  await emit(page, "menu-toggle-zen-mode");
  await expect(islands(page)).toHaveCount(1);
  await expect(page.locator(".ai-tab:visible")).toHaveCount(0);
  // The format bar is the sheet's top, as with tabs: no second window
  // bar's height of blank paper over it.
  const bar = page.locator(".format-bar:visible").first();
  const pane = page.locator('.split-pane[data-active-tab="true"]');
  await expect
    .poll(
      async () => (await bar.boundingBox())!.y - (await pane.boundingBox())!.y,
    )
    .toBeLessThan(2);
  await emit(page, "menu-toggle-zen-mode");
  await expect(islands(page)).toHaveCount(2);
});

test("the outline keeps the document's headings while the AI's tab is in use", async ({
  page,
}) => {
  await open(page);
  await page.locator('[data-rail-id="outline"]').click();
  const heading = page.locator(".outline-row", { hasText: "第三章" });
  await expect(heading).toBeVisible();
  await aiButton(page).click();
  // A click in the conversation puts its tab in use; the outline still
  // lists the document beside it.
  await page.locator(".ai-tab textarea").first().click();
  await expect(page.locator(".ai-tab textarea").first()).toBeFocused();
  await expect(heading).toBeVisible();
  // Its rows still go to the document's headings.
  await heading.click();
  await expect(page.locator(".ProseMirror:visible").first()).toBeFocused();
});

test("the sidebar put away, the document's island widens up to the AI's, which stays at the right", async ({
  page,
}) => {
  await open(page);
  await emit(page, "menu-toggle-sidebar");
  await aiButton(page).click();
  await expect(islands(page)).toHaveCount(2);
  await settled(page);
  const edges = () =>
    islands(page).evaluateAll((all) =>
      all.map((el) => {
        const b = el.getBoundingClientRect();
        return { left: b.left, right: b.right };
      }),
    );
  const [, aiOpen] = await edges();
  await emit(page, "menu-toggle-sidebar");
  await expect(page.locator(".sidebar")).toHaveClass(/sidebar-collapsed/);
  await settled(page);
  const [doc, ai] = await edges();
  expect(ai.right).toBeCloseTo(aiOpen.right, 0);
  expect(doc.right).toBeLessThanOrEqual(ai.left);
  // Opened again: placed as a resize of the window would place them (#937).
  await emit(page, "menu-toggle-sidebar");
  await expect(page.locator(".sidebar")).not.toHaveClass(/sidebar-collapsed/);
  await settled(page);
  const toggled = await edges();
  await page.setViewportSize({ width: 1201, height: 760 });
  await page.setViewportSize({ width: 1200, height: 760 });
  // Laid out at 1201 px for a moment more on a slow machine.
  await expect.poll(edges).toEqual(toggled);
});

test("the window's other tabs stay with the document when the AI opens", async ({
  page,
}) => {
  await open(page);
  await emit(page, "menu-settings");
  await expect(tabs(page)).toHaveText(["未命名", "设置：常用"]);
  await aiButton(page).click();
  await expect(islands(page)).toHaveCount(2);
  const rows = page.locator(".island-row");
  await expect(rows.first().locator(".tab-pill")).toHaveText([
    "未命名",
    "设置：常用",
  ]);
  await expect(rows.last().locator(".tab-pill")).toHaveText(["Textus AI"]);
});

test("with Alt held, a tab's drag moves its whole island", async ({ page }) => {
  await open(page);
  await emit(page, "menu-settings");
  await aiButton(page).click();
  const rows = page.locator(".island-row");
  await expect(rows).toHaveCount(2);
  const from = (await tabs(page).filter({ hasText: "设置" }).boundingBox())!;
  const sheet = (await page.locator("section.island").last().boundingBox())!;
  await page.keyboard.down("Alt");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 160, { steps: 10 });
  // The right edge of the AI's island: the whole island goes there.
  await page.mouse.move(sheet.x + sheet.width - 8, sheet.y + sheet.height / 2, {
    steps: 20,
  });
  await restedOn(page);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(rows.first().locator(".tab-pill")).toHaveText(["Textus AI"]);
  await expect(rows.last().locator(".tab-pill")).toHaveText([
    "未命名",
    "设置：常用",
  ]);

  // And back, the document's island to the left of the AI's: each first
  // open tab at its island's edge still joins its sheet's square corner.
  await tabs(page).filter({ hasText: "未命名" }).click();
  const back = (await tabs(page).filter({ hasText: "未命名" }).boundingBox())!;
  const left = (await page.locator("section.island").first().boundingBox())!;
  await page.keyboard.down("Alt");
  await page.mouse.move(back.x + back.width / 2, back.y + back.height / 2);
  await page.mouse.down();
  await page.mouse.move(back.x - 40, back.y + 160, { steps: 10 });
  await page.mouse.move(left.x + 8, left.y + left.height / 2, { steps: 20 });
  await restedOn(page);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(rows.first().locator(".tab-pill")).toHaveText([
    "未命名",
    "设置：常用",
  ]);
  await settled(page);
  const corners = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".island-row")].map((row) => {
      const bar = row.querySelector(".tab-bar");
      const first = bar?.querySelector(
        ":scope > .tab-strip > .tab-pill:not(.tab-pill-preview)",
      );
      const sheet = document.querySelector(
        `section.island[data-pane-id="${row.dataset.paneId}"]`,
      );
      return {
        joins:
          row.hasAttribute("data-at-corner") &&
          !!first?.classList.contains("tab-pill-active"),
        joined: !!sheet?.hasAttribute("data-corner-joined"),
      };
    }),
  );
  for (const { joins, joined } of corners) expect(joined).toBe(joins);
  expect(corners.some((c) => c.joins)).toBe(true);
});

test("with only Settings open, the AI opens beside it and can be used; Settings' island is kept, not rebuilt", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, {
    settings: { menuBarShown: false },
    animations: true,
  });
  await emit(page, "menu-settings");
  const doc = tabs(page).filter({ hasText: "未命名" });
  await doc.click();
  await doc.hover();
  await doc.locator(".tab-pill-close").click();
  await expect(tabs(page)).toHaveText(["设置：常用"]);
  const settings = page.locator("section.island").first();
  await settings.evaluate((el) => ((el as HTMLElement).dataset.mark = "kept"));
  await aiButton(page).click();
  await expect(page.locator("section.island")).toHaveCount(2);
  await expect(settings).toHaveAttribute("data-mark", "kept");
  await expect(page.locator(".ai-tab textarea").first()).toBeVisible();
});

test("let go in the middle of the document's island, it joins it; near its edge, it opens beside", async ({
  page,
}) => {
  await open(page);
  await aiButton(page).click();
  await expect(islands(page)).toHaveCount(2);
  const drag = async (fx: number) => {
    const a = (await tabs(page).last().boundingBox())!;
    const sheet = (await page.locator("section.island").first().boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x - 100, a.y + 200, { steps: 10 });
    await page.mouse.move(
      sheet.x + sheet.width * fx,
      sheet.y + sheet.height / 2,
      {
        steps: 20,
      },
    );
    await restedOn(page);
    await page.mouse.up();
  };
  await drag(0.5);
  await expect(islands(page)).toHaveCount(1);
  await expect(tabs(page)).toHaveText(["未命名", "Textus AI"]);
  // Near its top the room for a new island opens above; held over that
  // room it stays, and once the pointer leaves it upwards the island comes
  // back, the pointer over its row: let go there, the tab stays in it.
  {
    const a = (await tabs(page).last().boundingBox())!;
    const sheet = (await page.locator("section.island").first().boundingBox())!;
    const row = (await page.locator(".island-row").first().boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x - 100, a.y + 200, { steps: 10 });
    await page.mouse.move(
      sheet.x + sheet.width / 2,
      sheet.y + sheet.height * 0.02,
      {
        steps: 20,
      },
    );
    await restedOn(page);
    await expect(page.locator("section.island")).toHaveCount(2);
    const room = (await page.locator("section.island").first().boundingBox())!;
    await page.mouse.move(sheet.x + sheet.width / 2, room.y + room.height / 2, {
      steps: 10,
    });
    await restedOn(page);
    await expect(page.locator("section.island")).toHaveCount(2);
    await page.mouse.move(sheet.x + sheet.width / 3, row.y + row.height / 2, {
      steps: 10,
    });
    await restedOn(page);
    await expect(page.locator("section.island")).toHaveCount(1);
    await page.mouse.up();
    await expect(islands(page)).toHaveCount(1);
  }
  await drag(0.04);
  await expect(islands(page)).toHaveCount(2);
  await expect(
    page.locator(".island-row").first().locator(".tab-pill"),
  ).toHaveText(["Textus AI"]);
});

test("in a window already split, the AI opens as a column of its own at the right of all of it", async ({
  page,
}) => {
  await open(page);
  await emit(page, "menu-split-down");
  await expect(islands(page)).toHaveCount(2);
  await aiButton(page).click();
  await expect(islands(page)).toHaveCount(3);
  const ai = (await page.locator(".ai-tab").first().boundingBox())!;
  const docs = await page
    .locator("section.island")
    .evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect()).map((r) => [r.top, r.right]),
    );
  // Full height beside both stacked islands, right of each.
  for (const [, right] of docs.slice(0, 2)) expect(right).toBeLessThan(ai.x);
});

test("an unsaved document in front keeps the folder's conversation; + opens another beside it; History spans the tab", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false } });
  await emit(page, "receive-detached-tab", {
    path: "/n/第三章.md",
    content: "# 第三章\n\n雨下到第三天。\n",
    savedContent: "# 第三章\n\n雨下到第三天。\n",
    disk: { version: "v1", crlf: false, bom: false },
    sourceMode: false,
  });
  await expect(tabs(page)).toHaveText(["未命名", "第三章.md"]);
  await aiButton(page).click();
  const box = page.locator(".ai-tab textarea").first();
  await box.fill("第三章写了什么？");
  await box.press("Enter");
  const turns = page.locator(".ai-tab .inline-chat-messages");
  await expect(turns).toContainText("Canned dev-shim reply to:");
  await expect(page.locator(".ai-tab .agent-streaming")).toHaveCount(0);
  // A new, unsaved document in front: the conversation stays.
  await emit(page, "menu-new-file");
  await expect(tabs(page)).toHaveCount(4);
  const ai = tabs(page).filter({ hasText: "Textus AI" });
  await ai.click();
  await expect(turns).toContainText("第三章写了什么？");
  // The tab row's +, over a conversation, is New Conversation: a second
  // one, a tab of its own, in front. The island keeps History, no + of its
  // own.
  await expect(
    page.locator(".ai-tab:visible .agent-island-tools").getByRole("button", {
      name: "新对话",
    }),
  ).toHaveCount(0);
  const add = page
    .locator(".tab-bar", {
      has: page.locator('[aria-selected="true"]', { hasText: "Textus AI" }),
    })
    .locator(".tab-bar-add");
  await add.hover();
  await expect(page.getByRole("tooltip")).toHaveText("新对话");
  await add.click();
  await expect(ai).toHaveCount(2);
  await expect(
    page.locator(".ai-tab:visible .inline-chat-messages"),
  ).not.toContainText("第三章写了什么？");
  // History opens as wide as the tab, not a sliver.
  await page
    .locator(".ai-tab:visible .agent-island-tools [aria-haspopup=dialog]")
    .click();
  const menu = await page.locator(".chat-history-menu").boundingBox();
  const tab = await page.locator(".ai-tab:visible").boundingBox();
  expect(menu!.width).toBeGreaterThan(tab!.width - 40);
});

test("with the title on a row of its own, one document is a clean sheet under it, and it names the document over every tab, the AI's too", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { titleRowShown: true } });
  await pasteMarkdown(page, "# 第三章\n\n雨下到第三天。");
  // One document alone is a clean sheet under the title: no row of tabs.
  await expect(tabs(page)).toHaveCount(0);
  const titleRow = (await page.locator(".window-bar").boundingBox())!;
  const formats = (await page.getByRole("toolbar").boundingBox())!;
  expect(formats.y).toBeGreaterThanOrEqual(titleRow.y + titleRow.height);
  await aiButton(page).click();
  await expect(tabs(page)).toHaveText(["未命名", "Textus AI"]);
  const bar = (await page.locator(".window-bar").boundingBox())!;
  await expect(page.locator(".window-bar-title")).toBeVisible();
  for (const tab of await tabs(page).all())
    expect((await tab.boundingBox())!.y).toBeGreaterThanOrEqual(
      bar.y + bar.height - 1,
    );
  const button = (await aiButton(page).boundingBox())!;
  expect(button.y + button.height).toBeLessThanOrEqual(bar.y + bar.height);
});

test("however many tabs, the bar keeps bare room before its controls to move the window by, and the sidebar's name row moves it too", async ({
  page,
}) => {
  const names = Array.from(
    { length: 14 },
    (_, i) => `note ${i} with a long name.md`,
  );
  await page.addInitScript((names) => {
    const fs: Record<string, string> = {};
    for (const n of names) fs[`/w/${n}`] = `# ${n}\n`;
    window.__devFs = fs;
  }, names);
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { sidebarTitleShown: true } });
  for (const n of names) await openPath(page, `/w/${n}`);
  const grabbed = async () => {
    const status = (await page.locator(".window-bar-status").boundingBox())!;
    return page.evaluate(
      ([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return (
          !!hit?.closest("[data-tauri-drag-region]") &&
          !hit.closest(".tab-pill, button, .tab-bar")
        );
      },
      [status.x - 16, status.y + status.height / 2],
    );
  };
  expect(await grabbed()).toBe(true);
  // The AI's own row now ends at the controls: its room moves there.
  await aiButton(page).click();
  await expect(tabs(page).last()).toHaveText("Textus AI");
  expect(await grabbed()).toBe(true);
  // The sidebar's row at the window's top, its name shown, moves it too,
  // all of it.
  await page.locator(".activity-rail-item").first().click();
  await expect(page.locator(".sidebar-header")).toBeVisible();
  const title = (await page.locator(".sidebar-header").boundingBox())!;
  const moves = (x: number, y: number) =>
    page.evaluate(
      ([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return (
          !!hit?.closest("[data-tauri-drag-region]") && !hit.closest("button")
        );
      },
      [x, y],
    );
  expect(await moves(title.x + 4, title.y + title.height / 2)).toBe(true);
  // Its middle too (its right edge is the sidebar's resize handle).
  expect(
    await moves(title.x + title.width / 2, title.y + title.height / 2),
  ).toBe(true);
});

test("with no AI signed in, the conversation asks for a sign-in, not a message", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    window.__devInvokeResults = {
      codex_auth_status: { configured: false },
      claude_auth_status: { configured: false },
      provider_api_key_status: false,
    };
  });
  await aiButton(page).click();
  const view = page.locator(".agent-panel-view");
  await expect(view.getByRole("button", { name: "登录" })).toBeVisible();
  await expect(view.locator("textarea")).toHaveCount(0);
});

test("a chosen custom endpoint that isn't saved asks for a sign-in too", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, {
    settings: { menuBarShown: false, aiProvider: "custom" },
  });
  await aiButton(page).click();
  const view = page.locator(".agent-panel-view");
  await expect(view.getByRole("button", { name: "登录" })).toBeVisible();
  await expect(view.locator("textarea")).toHaveCount(0);
});

test("Memory opens from the tab's right-click and closes with its × or Esc", async ({
  page,
}) => {
  await open(page);
  await aiButton(page).click();
  const memory = page.locator(".agent-panel-memory");
  const fromMenu = async () => {
    const box = await page.locator(".ai-tab").boundingBox();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2, {
      button: "right",
    });
    await page.getByRole("menuitem", { name: "记忆" }).click();
    await expect(memory).toHaveCount(1);
  };
  await fromMenu();
  await page.getByRole("button", { name: "回到对话" }).click();
  await expect(memory).toHaveCount(0);
  await fromMenu();
  await page.keyboard.press("Escape");
  await expect(memory).toHaveCount(0);
  // Words selected in the document beside it don't keep the menu away.
  const editor = page.locator(".ProseMirror").first();
  await editor.click();
  await page.keyboard.type("Some words");
  await page.keyboard.press("ControlOrMeta+a");
  await fromMenu();
});

// An Android phone: iOS goes without Textus AI.
test.describe("on a phone", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
    viewport: { width: 402, height: 874 },
    hasTouch: true,
    isMobile: true,
  });

  test("the AI button brings the AI's tab forward from behind a document, and only then closes it, the documents kept", async ({
    page,
  }) => {
    await openApp(page);
    await aiButton(page).click();
    await page.locator(".tab-bar-add").first().click();
    await expect(tabs(page)).toHaveCount(3);
    // A document in front, the AI's tab behind it.
    await tabs(page).first().click();
    await aiButton(page).click();
    await expect(
      page.locator(".tab-pill.active, .tab-pill[aria-selected=true]"),
    ).toHaveText(/Textus AI/);
    await expect(tabs(page)).toHaveCount(3);
    await aiButton(page).click();
    await expect(tabs(page)).toHaveCount(2);
  });
});

async function aiFolderAsked(page: Page, settings: Record<string, unknown>) {
  await page.addInitScript(() => {
    const w = window;
    w.__devFs = { "/proj/a.md": "# A\n" };
    w.__devPickFolder = "/proj";
    w.__devInvokeResults = { load_agent_workspace: null };
  });
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page, { settings: { menuBarShown: false, ...settings } });
  await emit(page, "menu-open-folder");
  await expect(page.locator(".tree-row").first()).toBeVisible();
  await aiButton(page).click();
  const box = (await page.locator(".ai-tab").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, {
    button: "right",
  });
  await page.getByRole("menuitem", { name: "记忆" }).click();
  return () =>
    page.evaluate(() => {
      const calls = window.__devInvokeCalls;
      return calls?.filter((c) => c.cmd === "load_agent_workspace").at(-1)
        ?.rootOverride;
    });
}

test("the AI's folder is the one open in the sidebar, none once it closes", async ({
  page,
}) => {
  const lastRoot = await aiFolderAsked(page, {});
  await expect.poll(lastRoot).toBe("/proj");
  await emit(page, "menu-close-folder");
  await expect.poll(lastRoot).toBeNull();
});

test("a folder picked for the AI wins over the sidebar's", async ({ page }) => {
  const lastRoot = await aiFolderAsked(page, {
    agentWorkspaceRoot: "/research",
  });
  await expect.poll(lastRoot).toBe("/research");
});

test("with no row of tabs (Zen), the AI's island keeps a + of its own for a new conversation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page);
  await aiButton(page).click();
  const own = page
    .locator(".ai-tab:visible .agent-island-tools")
    .getByRole("button", { name: "新对话" });
  // The row's + is there: no second one.
  await expect(own).toHaveCount(0);
  await emit(page, "menu-toggle-zen-mode");
  await expect(page.locator(".tab-bar-add:visible")).toHaveCount(0);
  await expect(own).toBeVisible();
  await emit(page, "menu-toggle-zen-mode");
  await expect(own).toHaveCount(0);
});

// A long conversation took the / list's share of the panel's squeeze too,
// until the list was a line: the conversation has only the room left over.
test("the / list keeps its height however long the conversation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 700 });
  await openApp(page);
  await aiButton(page).click();
  const input = page.locator(".agent-panel-body .inline-chat-input");
  await input.click();
  await page.keyboard.type("hello");
  await page.keyboard.press("Enter");
  await expect(page.locator(".agent-panel-empty")).toHaveCount(0);
  await input.click();
  await page.keyboard.type("/");
  const list = page.locator(".agent-panel-body .composer-picker");
  await expect(list).toBeVisible();
  const before = (await list.boundingBox())!.height;
  // A long conversation, as weeks of use leave one.
  await page
    .locator(".agent-panel-body .inline-chat-messages")
    .evaluate((messages) => {
      const long = document.createElement("div");
      long.style.height = "6000px";
      messages.prepend(long);
    });
  await expect
    .poll(async () => (await list.boundingBox())!.height)
    .toBeCloseTo(before, 0);
});

// The composer's top edge drags its box taller, kept; a double click lets
// it grow by its text alone again.
test("the composer's top edge drags its box taller", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page);
  await aiButton(page).click();
  const input = page.locator(".agent-panel-body .inline-chat-input");
  await expect(input).toBeVisible();
  const before = (await input.boundingBox())!.height;
  const grip = page.locator(".agent-panel-body .composer-grip");
  const at = (await grip.boundingBox())!;
  const x = at.x + at.width / 2;
  const y = at.y + at.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 60, { steps: 4 });
  await page.mouse.move(x, y - 120, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => (await input.boundingBox())!.height)
    .toBeGreaterThan(before + 100);
  // Typed into, it keeps the height it was given.
  await input.click();
  await page.keyboard.type("a line");
  expect((await input.boundingBox())!.height).toBeGreaterThan(before + 100);
  await grip.dblclick();
  await expect
    .poll(async () => (await input.boundingBox())!.height)
    .toBeLessThan(before + 10);
});

// The composer is as tall as its text, line by line, with no scrollbar
// until it reaches its most; CJK lines too, whose boxes aren't whole pixels.
test("the composer grows with its text and scrolls only past its most", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await openApp(page);
  await aiButton(page).click();
  const input = page.locator(".agent-panel-body .inline-chat-input");
  await input.click();
  const box = () =>
    input.evaluate((el) => ({
      height: el.getBoundingClientRect().height,
      overflows: el.scrollHeight > el.clientHeight + 1,
    }));
  const empty = await box();
  expect(empty.overflows).toBe(false);
  await page.keyboard.type("中文一行");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("第二行");
  const two = await box();
  expect(two.height).toBeGreaterThan(empty.height + 10);
  expect(two.overflows).toBe(false);
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("more");
  }
  const full = await box();
  expect(full.overflows).toBe(true);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await expect
    .poll(async () => (await box()).height)
    .toBeCloseTo(empty.height, 0);
});

// Shown again with two conversations open, each used to open an island of
// its own: three islands where there had been two.
test("hidden and shown again with two conversations open, they come back in one island", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1300, height: 800 });
  await page.addInitScript(() => {
    window.__devFs = { "/proj/a.md": "# A\n" };
    window.__devPickFolder = "/proj";
  });
  await openApp(page);
  await emit(page, "menu-open-folder");
  await page.locator(".tree-row", { hasText: "a.md" }).dblclick();
  const send = async (text: string) => {
    const box = page.locator(".ai-tab:visible textarea").first();
    await box.fill(text);
    await box.press("Enter");
    await expect(
      page.locator(".ai-tab:visible .inline-chat-messages"),
    ).toContainText("Canned dev-shim reply to:");
  };
  await aiButton(page).click();
  await send("第一段");
  await page.locator(".tab-bar-add:visible").last().click();
  await expect(tabs(page)).toHaveCount(3);
  await send("第二段");
  await expect(islands(page)).toHaveCount(2);
  for (let round = 0; round < 2; round++) {
    await aiButton(page).click();
    await expect(islands(page)).toHaveCount(1);
    await expect(tabs(page)).toHaveCount(1);
    await aiButton(page).click();
    await expect(tabs(page)).toHaveCount(3);
    await expect(islands(page)).toHaveCount(2);
  }
});
