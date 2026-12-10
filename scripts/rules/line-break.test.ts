import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const src = join(__dirname, "../../src");
const sheets = (readdirSync(src, { recursive: true }) as string[])
  .filter((file) => file.endsWith(".css"))
  .map((file) => [file, readFileSync(join(src, file), "utf8")] as const);

// Korean breaks only at spaces by inheriting keep-all from the root. A
// component's `word-break: break-word` broke that, which once took a rule on
// every element to undo; overflow-wrap says the same without touching it.
// Caught: Korean text broken inside its words wherever a component had set
// `word-break: break-word` (1.4.10).
it("lets every component inherit the language's word-break", () => {
  const offenders = sheets
    .filter(([, css]) => /word-break:\s*break-word/.test(css))
    .map(([file]) => file);
  expect(offenders).toEqual([]);
  const universal = sheets.filter(([, css]) => /:lang\(ko\)\s+\*/.test(css));
  expect(universal.map(([file]) => file)).toEqual([]);
});
