import { expect, test } from "@playwright/test";
import { openApp } from "./helpers";
import { openDoc } from "./perf/session-actions";

// Each tab out of front keeps what its editor left (editor/tab-left.ts),
// however soon after it showed the next tab came: the editor's state is
// read from the editor itself as it goes, not through the runner, which
// knew it a render later (in WebKit, every other tab kept nothing).

test("every tab left at once still keeps its editor's state", async ({
  page,
}) => {
  await openApp(page, { settings: { newDocumentMode: "tab" } });
  const body = Array.from(
    { length: 200 },
    (_, i) => `Paragraph ${i} of a document opened among others.`,
  ).join("\n\n");
  for (let i = 0; i < 8; i++)
    await page.evaluate(openDoc, {
      path: `/kept/tab-${i}.md`,
      markdown: `# Tab ${i}\n\n${body}`,
    });
  const kept = await page.evaluate(
    () =>
      (
        window as unknown as {
          __textusMemory: () => Record<string, { entries: number }>;
        }
      ).__textusMemory()["tabs left: editors"].entries,
  );
  // The seven before the one in front (and the window's first, if it had
  // an editor).
  expect(kept).toBeGreaterThanOrEqual(7);
});
