import { describe, expect, it } from "vitest";
import { PLAYGROUND_ROOT, sampleChoice, seedFiles } from "./samples";

const NAMES = [
  "红楼梦/第001回 甄士隐梦幻识通灵 贾雨村风尘怀闺秀.md",
  "AI 写的草稿.md",
  "功能示范.md",
  "images/textus.svg",
  "Welcome.md",
  "AI draft.md",
];

describe("the samples a first visit gets", () => {
  it("are the Chinese ones in Chinese, opening on the draft", () => {
    for (const lang of ["zh", "zh-Hant"] as const) {
      const { names, open } = sampleChoice(lang, NAMES);
      expect(names).not.toContain("Welcome.md");
      expect(names).not.toContain("AI draft.md");
      expect(names).toContain("AI 写的草稿.md");
      expect(open).toBe("AI 写的草稿.md");
    }
  });

  it("add the English ones in any other language, opening on Welcome", () => {
    const { names, open } = sampleChoice("fr", NAMES);
    expect(names).toEqual(NAMES);
    expect(open).toBe("Welcome.md");
  });

  it("are read into the playground's folder", async () => {
    const loaders = Object.fromEntries(
      NAMES.map((name) => [`./samples/${name}`, async () => `text of ${name}`]),
    );
    const { files, open } = await seedFiles("en", loaders);
    expect(open).toBe(`${PLAYGROUND_ROOT}/Welcome.md`);
    expect(files[`${PLAYGROUND_ROOT}/AI draft.md`]).toBe("text of AI draft.md");
    expect(Object.keys(files)).toHaveLength(NAMES.length);
  });

  it("bundle the novel's first five chapters, the picture and the drafts", async () => {
    const { files } = await seedFiles("en");
    const paths = Object.keys(files);
    expect(
      paths.filter((p) => p.startsWith(`${PLAYGROUND_ROOT}/红楼梦/`)),
    ).toHaveLength(5);
    expect(files[`${PLAYGROUND_ROOT}/images/textus.svg`]).toMatch(/^<svg/);
    expect(files[`${PLAYGROUND_ROOT}/功能示范.md`]).toContain(
      "images/textus.svg",
    );
    expect(files[`${PLAYGROUND_ROOT}/Welcome.md`]).toContain(
      "images/textus.svg",
    );
    const draft = files[`${PLAYGROUND_ROOT}/AI 写的草稿.md`];
    expect(draft.length).toBeGreaterThan(500);
    expect(draft.length).toBeLessThan(4000);
  });
});
