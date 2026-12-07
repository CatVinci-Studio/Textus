import { describe, expect, it } from "vitest";
import { resolveStrings } from "../../../platform/i18n/strings";
import { AI_PRESETS } from "../../../panels/ai/chat/quick-ask/ai-presets";
import {
  selectedTextBlock,
  skillBlock,
} from "../../../panels/ai/chat/user-message";
import { playgroundAsk } from "./ask";
import { fill } from "../../../platform/i18n/fill";
import { languageName } from "../../../panels/ai/chat/quick-ask/ai-presets";

const en = resolveStrings("en");
const zh = resolveStrings("zh");

describe("playgroundAsk", () => {
  it("reads each preset's words, in the UI language, as its action", () => {
    const actions = AI_PRESETS.map((p) => playgroundAsk(zh[p.text], zh, "zh"));
    expect(
      actions.map((a) => (a.kind === "action" ? a.action : a.kind)),
    ).toEqual([
      "polish",
      "shorten",
      "expand",
      "proofread",
      "summarize",
      "translate",
    ]);
  });

  it("keeps the selection the preset was sent with", () => {
    const message = `${selectedTextBlock("一段文字")}\n\n${en.aiPresetShortenAsk}`;
    expect(playgroundAsk(message, en, "en")).toEqual({
      kind: "action",
      action: "shorten",
      selection: "一段文字",
      to: null,
    });
  });

  it("reads a preset's skill, typed or loaded, as its action", () => {
    expect(
      playgroundAsk(`/tighten ${en.aiPresetShortenAsk}`, en, "en"),
    ).toMatchObject({
      kind: "action",
      action: "shorten",
    });
    const loaded = `${skillBlock("proofread", "Fix typos.")}\n\n${en.aiPresetProofreadAsk}`;
    expect(playgroundAsk(loaded, en, "en")).toMatchObject({
      kind: "action",
      action: "proofread",
    });
    expect(playgroundAsk("/translate", en, "en")).toMatchObject({
      action: "translate",
    });
  });

  it("names a skill it can't run", () => {
    expect(playgroundAsk("/theme a dark blue one", en, "en")).toEqual({
      kind: "skill",
      name: "theme",
    });
    expect(
      playgroundAsk(skillBlock("my-own-skill", "Do it."), en, "en"),
    ).toEqual({
      kind: "skill",
      name: "my-own-skill",
    });
  });

  it("takes anything else as free chat", () => {
    expect(playgroundAsk("Write me a poem about cats", en, "en")).toEqual({
      kind: "chat",
    });
    // Another language's preset words are typed text here.
    expect(playgroundAsk(zh.aiPresetPolishAsk, en, "en")).toEqual({
      kind: "chat",
    });
  });

  it("reads a button's ask with its scope and language filled in", () => {
    const polish = fill(zh.aiPresetPolishAsk, { scope: "全文" });
    expect(playgroundAsk(polish, zh, "zh")).toMatchObject({ action: "polish" });
    const translate = fill(en.aiPresetTranslateAsk, {
      scope: "the whole document",
      lang: languageName("en", "zh-Hant"),
    });
    expect(playgroundAsk(`/translate ${translate}`, en, "en")).toMatchObject({
      action: "translate",
      to: "zh-Hant",
    });
  });
});
