import { expect, it } from "vitest";
import { changesSince } from "./changes";

const README = `# Vim

- **9.9.9** is not a version of it, only bold text in a list.

## Changes

- **0.3.2** - Its icon is Vim's own logo.
- **0.3.1** - Two things:
  - \`zz\` centres the line.

  And a paragraph.
- **0.3.0-rc.1** - Tried out.
- **0.1.0-0.2.4** - The first versions.

<!-- ai-tools -->
## Tools for Textus AI

- \`vim\`: Presses keys.
`;

it("gives the versions after the installed one, up to the one offered", () => {
  expect(changesSince(README, "0.3.0", "0.3.2")).toBe(
    [
      "- **0.3.2** - Its icon is Vim's own logo.",
      "- **0.3.1** - Two things:",
      "  - `zz` centres the line.",
      "",
      "  And a paragraph.",
    ].join("\n"),
  );
  expect(changesSince(README, "0.3.1", "0.3.2")).toBe(
    "- **0.3.2** - Its icon is Vim's own logo.",
  );
  // The README may already list a version the catalog doesn't offer yet.
  expect(changesSince(README, "0.3.0", "0.3.1")).not.toContain("0.3.2");
});

it("orders pre-releases, and counts a run of versions by its last", () => {
  expect(changesSince(README, "0.2.4", "0.3.0")).toBe(
    "- **0.3.0-rc.1** - Tried out.",
  );
  expect(changesSince(README, "0.2.0", "0.2.4")).toBe(
    "- **0.1.0-0.2.4** - The first versions.",
  );
});

it("reads a list with no bold, or a v, and nothing in a code block", () => {
  const readme = "```md\n- **2.0.0** - An example.\n```\n* v1.1.0: Faster.\n";
  expect(changesSince(readme, "1.0.0", "2.0.0")).toBe("* v1.1.0: Faster.");
});

it("is empty for a README with no such list", () => {
  expect(
    changesSince("# Mine\n\n- Does 3.5.1 things\n", "1.0.0", "2.0.0"),
  ).toBe("");
  expect(changesSince("", "1.0.0", "2.0.0")).toBe("");
});
