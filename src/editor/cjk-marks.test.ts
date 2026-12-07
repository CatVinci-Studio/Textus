import { describe, expect, it } from "vitest";
import { cjkMarks } from "./cjk-marks";

/** The marks a CJK run owns, as the characters at those ranges. */
const owned = (text: string) =>
  cjkMarks(text).map(([from, to]) => text.slice(from, to));

describe("cjkMarks", () => {
  it("gives a Chinese quotation's marks to it, an English one's to English", () => {
    expect(
      owned("他说：“我们走吧。”然后 He said “let’s go” and left…"),
    ).toEqual(["“", "”"]);
  });

  it("gives a Chinese quotation in English text its marks", () => {
    expect(owned("The sign read “你好” — nothing more.")).toEqual(["“", "”"]);
  });

  it("judges each mark by the run it opens or closes", () => {
    // Opening quotes look ahead, closing ones and … — look back.
    expect(owned("中文“English”中文")).toEqual([]);
    expect(owned("English “中文” English")).toEqual(["“", "”"]);
    expect(owned("等等……然后——走了")).toEqual(["……", "——"]);
    expect(owned("wait… then — gone")).toEqual([]);
    expect(owned("‘東京’で会いましょう")).toEqual(["‘", "’"]);
    expect(owned("한국어 “인용” 문장")).toEqual(["“", "”"]);
  });

  it("keeps an apostrophe in a Latin word Latin inside Chinese text", () => {
    expect(owned("这是 Tom’s 的书。")).toEqual([]);
  });

  it("looks past digits and other marks, not spaces, then to the other side", () => {
    expect(owned("他说：“……”")).toEqual(["“……”"]);
    expect(owned("“2024”年")).toEqual(["“", "”"]);
    // CJK text sets its marks without spaces.
    expect(owned("“你好” — and then")).toEqual(["“", "”"]);
    expect(owned("“2024” year")).toEqual([]);
    expect(owned("“…”")).toEqual([]);
  });

  it("reads characters past the Basic Multilingual Plane as one", () => {
    expect(owned("𠀀“𠀀”")).toEqual(["“", "”"]);
  });
});
