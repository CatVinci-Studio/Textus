import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// A combining mark (H̄'s bar) sits over its letter only when one face draws
// both; in Chromium the CJK faces put it beside. Latin faces lead the one
// text stack whatever the language, which no language block reorders.
// Caught: H̄ drawn with its bar beside the letter where a language put
// its CJK face first (1.4.4).
it("leads the text stack with Latin faces, in every language", () => {
  const css = readFileSync(
    join(__dirname, "../../src/ui/tokens/base.css"),
    "utf8",
  );
  const stacks = [...css.matchAll(/--font-text-sans:\s*([^;]+);/g)];
  expect(stacks).toHaveLength(1);
  expect(stacks[0][1].trim()).toBe(
    "Inter, var(--font-system-ui), var(--font-cjk-sans)",
  );
});
