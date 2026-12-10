import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exampleAnswer, type Example } from "./examples";
import { enExample } from "./examples/en";
import { zhExample } from "./examples/zh";
import type { PlaygroundAction } from "./ask";

const sample = (name: string) =>
  readFileSync(new URL(`../samples/${name}`, import.meta.url), "utf8");

/** The sample's blocks as the editor sends them: a paragraph each. */
const blocksOf = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((markdown, i) => ({ id: `b${i}`, markdown: markdown.trim() }))
    .filter((b) => b.markdown);

const BOTH: [string, Example][] = [
  ["AI 写的草稿.md", zhExample],
  ["AI draft.md", enExample],
];

const ask = (
  action: PlaygroundAction,
  blocks: { id: string; markdown: string }[],
) =>
  exampleAnswer({ action, lang: "en", blocks }, undefined, async () => [
    zhExample,
    enExample,
  ]);

describe("the examples", () => {
  it("hold each sample block for block, as it is written", () => {
    for (const [name, example] of BOTH)
      expect(example.blocks.map((b) => b.was)).toEqual(
        blocksOf(sample(name)).map((b) => b.markdown),
      );
  });

  it("pin each slip to words its block holds, and expand after a block there", () => {
    for (const [, example] of BOTH) {
      for (const slip of example.slips)
        expect(example.blocks[slip.block].was).toContain(slip.anchor ?? "");
      expect(example.blocks[example.expand.after]).toBeDefined();
    }
  });
});

describe("exampleAnswer", () => {
  const blocks = blocksOf(sample("AI draft.md"));

  it("rewrites every paragraph of the sample, leaving its heading", async () => {
    const answer = await ask("polish", blocks);
    expect(answer?.edits.map((e) => e.block)).toEqual(["b1", "b2", "b3", "b4"]);
    expect(answer?.edits[0]).toMatchObject({
      action: "replace",
      text: enExample.blocks[1].polish,
    });
  });

  it("translates the heading too", async () => {
    const answer = await ask("translate", blocks);
    expect(answer?.edits).toHaveLength(5);
  });

  it("answers for the blocks asked on alone", async () => {
    const answer = await ask("shorten", [blocks[2]]);
    expect(answer?.edits).toEqual([
      { action: "replace", block: "b2", text: enExample.blocks[2].shorten },
    ]);
  });

  it("adds a paragraph for Expand, comments for Proofread, words for Summarize", async () => {
    expect((await ask("expand", blocks))?.edits).toEqual([
      { action: "insert_after", block: "b2", text: enExample.expand.text },
    ]);
    const found = await ask("proofread", blocks);
    expect(found?.comments.map((c) => c.anchor)).toEqual(
      enExample.slips.map((s) => s.anchor),
    );
    expect((await ask("summarize", blocks))?.reply).toBe(enExample.summary);
  });

  it("has nothing for text no example was written for", async () => {
    expect(
      await ask("polish", [{ id: "x", markdown: "My own words." }]),
    ).toBeNull();
    // A sample's block Expand doesn't add after.
    expect(await ask("expand", [blocks[4]])).toBeNull();
  });
});
