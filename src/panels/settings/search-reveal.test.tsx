// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { findEntryElement, harvestPage } from "./settings-search";
import { revealEntry } from "./SettingsSearch";

afterEach(() => {
  document.body.innerHTML = "";
});

it("a search result for a row inside a fold unfolds every fold around it", () => {
  document.body.innerHTML = `
    <details class="settings-advanced" id="outer">
      <summary>Advanced</summary>
      <details class="settings-fold" id="inner">
        <summary>Body text</summary>
        <label class="settings-row"><div class="settings-row-label"><span>Network proxy</span></div><input /></label>
      </details>
      <label class="settings-row"><div class="settings-row-label"><span>Ask before copying</span></div><input type="checkbox" /></label>
    </details>`;
  const entries = harvestPage(document.body, "general");
  // The rows are read although folded: they are in the DOM.
  const proxy = entries.find((e) => e.label === "Network proxy")!;
  const ask = entries.find((e) => e.label === "Ask before copying")!;
  Element.prototype.scrollIntoView = () => {};
  expect(document.querySelector<HTMLDetailsElement>("#outer")!.open).toBe(
    false,
  );
  revealEntry(findEntryElement(document.body, proxy)!);
  expect(document.querySelector<HTMLDetailsElement>("#outer")!.open).toBe(true);
  expect(document.querySelector<HTMLDetailsElement>("#inner")!.open).toBe(true);
  // A row in the outer fold only opens that one.
  document.querySelectorAll("details").forEach((d) => (d.open = false));
  revealEntry(findEntryElement(document.body, ask)!);
  expect(document.querySelector<HTMLDetailsElement>("#outer")!.open).toBe(true);
  expect(document.querySelector<HTMLDetailsElement>("#inner")!.open).toBe(
    false,
  );
});
