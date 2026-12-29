import { expect, test } from "@playwright/test";
import { openApp, pasteMarkdown, settled } from "./helpers";

test("a page exported while its pictures still load has every diagram drawn (#989)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 780 });
  await openApp(page);
  await page.route("https://pictures.test/**", async (route) => {
    // Latency: the network's, longer than the rest after which far drawings
    // are let go.
    await new Promise((done) => setTimeout(done, 700));
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"/>',
    });
  });
  const diagram = (i: number) =>
    `\`\`\`mermaid\nflowchart TD\n  A${i}[Start] --> B[End]\n\`\`\``;
  const blocks = Array.from(
    { length: 40 },
    (_, i) =>
      `Paragraph ${i} ${"some words ".repeat(40)}\n\n![](https://pictures.test/${i}.svg)` +
      (i % 5 === 0 ? `\n\n${diagram(i)}` : ""),
  );
  await pasteMarkdown(page, blocks.join("\n\n"));
  await page
    .locator(".editor-scroll")
    .first()
    .evaluate((s) => s.scrollTo(0, 0));
  await settled(page);
  const drawn = await page.evaluate(async () => {
    const path = "/src/panels/export/export-page.ts";
    const { preparePage } = await import(/* @vite-ignore */ path);
    const { html } = await preparePage(
      document.querySelector('[data-active-tab="true"] .milkdown'),
      { id: "x", path: null, content: "" },
      {
        format: "pdf",
        from: "/x.pdf",
        images: "document",
        drawn: "light",
        settle: true,
      },
    );
    const copy = new DOMParser().parseFromString(html as string, "text/html");
    return [...copy.querySelectorAll(".mermaid-preview")].map(
      (box) => !!box.querySelector("svg"),
    );
  });
  expect(drawn).toEqual(Array(8).fill(true));
});
