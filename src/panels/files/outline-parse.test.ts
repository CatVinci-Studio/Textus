import { describe, expect, it } from "vitest";
import { parseHeadings, sourceAnchors } from "./outline-parse";
import { plainInline as headingLabel } from "../../platform/utils/markdown-plain";
import { headingsOf } from "../../platform/utils/markdown-headings";

const texts = (md: string) => parseHeadings(md).map((h) => h.text);

describe("parseHeadings", () => {
  it("skips headings inside fenced code", () => {
    expect(texts("# A\n```sh\n# comment\n```\n## B")).toEqual(["A", "B"]);
    // Nor a comment in the front matter's YAML.
    expect(texts("---\n# draft\ntitle: T\n---\n# A")).toEqual(["A"]);
    // Nor one commented out: `<!--` opens an HTML block until `-->`.
    expect(texts("<!--\n# Old\n-->\n# A <!-- x -->\n**B**\n===")).toEqual([
      "A <!-- x -->",
      "**B**",
    ]);
    // `<!-->` closes at once; a fence inside a comment opens no code; a
    // thematic break over `---` is two rules, not a heading.
    expect(texts("<!-->\n# A\n<!--\n```\n-->\n# B\n***\n---\n# C")).toEqual([
      "A",
      "B",
      "C",
    ]);
  });

  it("counts every heading the editor does: indented, empty and setext", () => {
    expect(texts("# A\n  ## B\n\n##\n\nC\n===\n\nD\n---\n\n# E")).toEqual([
      "A",
      "B",
      "",
      "C",
      "D",
      "E",
    ]);
    // A rule after a blank line is a rule, not a heading.
    expect(texts("A\n\n---\n# B")).toEqual(["B"]);
  });

  it("finds headings after a fence opened in a list item", () => {
    const md =
      "### Lists\n\n1. Red\n2. ```\n   Green\n   ```\n3. Blue\n\n### Task List";
    expect(texts(md)).toEqual(["Lists", "Task List"]);
  });

  it("handles fences inside blockquotes", () => {
    expect(texts("> ```\n> # not a heading\n> ```\n# After")).toEqual([
      "After",
    ]);
  });

  it("closes a fence only on the same character, at least as long", () => {
    const md = "````\n```\n# inside\n~~~\n````\n# After";
    expect(texts(md)).toEqual(["After"]);
  });

  it("does not take inline code with backticks for a fence", () => {
    expect(texts("```a``` b\n# After")).toEqual(["After"]);
  });

  it("keeps a fence open when the would-be closer has an info string", () => {
    expect(texts("```\n``` js\n# inside\n```\n# After")).toEqual(["After"]);
  });

  it("reads no heading inside a $$ formula (#851)", () => {
    const issue =
      "# 标题1\n\n$$\n\\mathcal S_v=(a_{v,k})_{k=1}^{n_v},\n\\qquad\na_{v,k}=(c_{i_k},d_{v,k},\\phi(w_{v,k})).\n\\tag{4-2}\n$$\n\n# 标题2\n\n# 标题3";
    expect(texts(issue)).toEqual(["标题1", "标题2", "标题3"]);
    // A lone `=` or `-` under a formula's line is no setext underline, nor a
    // `#` line an ATX heading; in a list item too, and loosely fenced.
    for (const body of [
      "$$\n\\mathcal L_{\\mathrm{GRU}}\n=\n-\\frac{1}{3}\n\\tag{4-5}\n$$",
      "$$\na\n-\nb\n$$",
      "$$\na\n# b\n$$",
      "$$a\n=\nb$$",
      "- $$\n  a\n  =\n  $$",
    ])
      expect(texts(`# A\n\n${body}\n\n# B`)).toEqual(["A", "B"]);
  });

  it("reads a $$ line as the editor does when it opens no block", () => {
    // `$$x$$` alone is inline maths: a paragraph a setext line can head.
    expect(texts("$$x$$\n===\n# B")).toEqual(["$$x$$", "B"]);
    // With words after it too, whatever closes later.
    expect(texts("$$x$$ is famous\n\n# B")).toEqual(["B"]);
    expect(texts("$$x$$ is\n=\ny$$\n\n# B")).toEqual(["$$x$$ is", "B"]);
    // Words with a `$` after the opener open a block only if one closes.
    expect(texts("$$x$ is\n=\n# B")).toEqual(["$$x$ is", "B"]);
    expect(texts("$$x$ is\n=\ny$$\n\n# B")).toEqual(["B"]);
  });

  it("scans a text once for all who ask, and again once it changes", () => {
    const md = "# A\n\nText\n===";
    const first = headingsOf(md);
    // The outline, a plugin's getOutline and a jump share one scan.
    expect(headingsOf(`${md}`)).toBe(first);
    expect(Object.isFrozen(first)).toBe(true);
    expect(headingsOf(`${md}\n# B`)).not.toBe(first);
    expect(headingsOf(`${md}\n# B`).map((h) => h.text)).toEqual([
      "A",
      "Text",
      "B",
    ]);
  });

  it("keeps each document's scan while two documents take turns", () => {
    const left = "# Left\n\ntext";
    const right = "# Right\n\ntext";
    const first = headingsOf(left);
    const second = headingsOf(right);
    // Focus moving between two islands, each asking for its own text.
    for (let i = 0; i < 3; i++) {
      expect(headingsOf(`${left}`)).toBe(first);
      expect(headingsOf(`${right}`)).toBe(second);
    }
  });

  it("gives the anchors the editor gives, math kept", () => {
    expect(
      sourceAnchors(["Energy $E=mc^2$", "`Code` *now*", "Energy $E=mc^2$"]),
    ).toEqual(["energy-emc2", "code-now", "energy-emc2-1"]);
    // A heading already named like a repeat's number takes the next one.
    expect(sourceAnchors(["A", "A", "A-1"])).toEqual(["a", "a-1", "a-1-1"]);
  });

  it("keeps underscores inside words, code and maths", () => {
    expect(headingLabel("get_user_name and _this_")).toBe(
      "get_user_name and this",
    );
    expect(headingLabel("Use `a_b_c` here")).toBe("Use a_b_c here");
    expect(headingLabel("Sum $a_1 + b_2$")).toBe("Sum $a_1 + b_2$");
    expect(sourceAnchors(["snake_case_name"])).toEqual(["snake_case_name"]);
  });
});
