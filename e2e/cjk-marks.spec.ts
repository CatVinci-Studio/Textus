import { expect, test, type Page } from "@playwright/test";
import { openApp, pasteMarkdown } from "./helpers";

// “ ” ‘ ’ … — are drawn full-width in a Chinese, Japanese or Korean
// sentence and half-width in a Latin one, judged per run, not by the
// document's or the interface's language: the face that draws each is the
// first of its element's font stack.

/** The first face of the stack each occurrence of `mark` in the sentence
 *  holding `sentence` is drawn from. */
function facesOf(page: Page, sentence: string, mark: string) {
  return page.evaluate(
    ([sentence, mark]) => {
      const root = document.querySelector(
        '[data-active-tab="true"] .ProseMirror',
      )!;
      const block = [...root.querySelectorAll("p, li, h1, h2")].find((el) =>
        el.textContent!.includes(sentence),
      )!;
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      const faces: string[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        if (node.textContent!.includes(mark))
          faces.push(
            getComputedStyle(node.parentElement!)
              .fontFamily.split(",")[0]
              .replace(/"/g, "")
              .trim(),
          );
      return faces;
    },
    [sentence, mark] as const,
  );
}

const WIDE = /^Textus Text Punct/;
/** A punctuation face, the interface's or a text's (not "Textus No Punct"). */
const ANY_PUNCT = /^Textus (Text )?Punct/;

for (const theme of ["default", "paper"]) {
  test(`marks follow their sentence, not the document (${theme})`, async ({
    page,
  }) => {
    await openApp(page, {
      settings: { language: "zh", themeId: theme },
    });
    await pasteMarkdown(
      page,
      [
        "城市更新不只是拆旧建新。他说：“我们走吧……”大家都笑了——然后散去。",
        "很多居民已经在这里生活了几十年，他们的记忆和街道连在一起。",
        "Then he said “let’s go” and left… — in English.",
      ].join("\n\n"),
    );
    await expect
      .poll(() =>
        page
          .locator('[data-active-tab="true"] .ProseMirror')
          .getAttribute("lang"),
      )
      .toBe("zh-Hans");
    for (const mark of ["“", "”", "…", "—"])
      for (const face of await facesOf(page, "我们走吧", mark))
        expect(face, mark).toMatch(WIDE);
    for (const mark of ["“", "’", "…", "—"]) {
      const faces = await facesOf(page, "let’s go", mark);
      expect(faces.length, mark).toBeGreaterThan(0);
      for (const face of faces) expect(face, mark).not.toMatch(ANY_PUNCT);
    }
  });
}

test("a Chinese quotation in an English document is wide", async ({ page }) => {
  await openApp(page, { settings: { language: "en" } });
  await pasteMarkdown(
    page,
    "An English note about the city, written over two long months.\n\nThe sign read “欢迎光临” and nothing more — so we went in.",
  );
  for (const mark of ["“", "”"])
    expect(await facesOf(page, "欢迎光临", mark)).toEqual([
      "Textus Text Punct SC",
    ]);
  for (const face of await facesOf(page, "欢迎光临", "—"))
    expect(face).not.toMatch(ANY_PUNCT);
});

test("a Japanese document's marks take the Japanese face", async ({ page }) => {
  await openApp(page, { settings: { language: "en" } });
  await pasteMarkdown(
    page,
    "吾輩は猫である。名前はまだ無い。彼は“どこで生れたか”と聞いた……\n\nHe asked “where were you born?”",
  );
  for (const mark of ["“", "”", "…"])
    expect(await facesOf(page, "どこで", mark), mark).toEqual([
      "Textus Text Punct JP",
    ]);
  for (const face of await facesOf(page, "where were", "“"))
    expect(face).not.toMatch(ANY_PUNCT);
});

test("a font you chose draws a Chinese document's text and marks", async ({
  page,
}) => {
  await openApp(page, { settings: { language: "en", docFont: "Georgia" } });
  await pasteMarkdown(page, "他说：“我们走吧。”大家都笑了，然后慢慢散去。");
  for (const face of [
    ...(await facesOf(page, "我们走吧", "他说")),
    ...(await facesOf(page, "我们走吧", "“")),
  ])
    expect(face).toBe("Georgia");
});
