// @vitest-environment jsdom

import { act, cleanup, render, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installTestLocalStorage } from "../../../../platform/dev/test-local-storage";
import type { ChatComposerHandle, ChatComposerProps } from "../composer-types";

type OnSend = ChatComposerProps["onSend"];

// The workspace has the built-in Proofread, not the market's Tighten.
vi.mock("../../../../platform/ipc", async () => {
  const actual = await vi.importActual<
    typeof import("../../../../platform/ipc")
  >("../../../../platform/ipc");
  return {
    ...actual,
    ai: {
      loadAgentWorkspace: vi.fn().mockResolvedValue({
        skills: [{ name: "proofread", description: "", prompt: "PROOF" }],
      }),
      listSkills: vi.fn().mockResolvedValue([]),
      listProjectFiles: vi.fn().mockResolvedValue([]),
    },
  };
});
vi.mock("../../provider-catalog", () => ({
  useActiveProvider: () => ({ supportsVision: true }),
  useWebSearchStatus: () => null,
}));

vi.mock("../deep-thinking", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useCanThinkDeeper: () => false,
}));

installTestLocalStorage();
const { ChatComposer } = await import("../ChatComposer");
const { sendPresetInQuickAsk } = await import("../composer-asks");
const presets = await import("./ai-presets");
const { aiButtons, aiPresetItems, presetMessage, buttonPreset, buttonAtKey } =
  presets;
const { buttonScope, scopeLine, charUnits, LONG_DOCUMENT_UNITS } =
  await import("./button-scope");
const { resolveStrings } = await import("../../../../platform/i18n/strings");
const { chatLabels } = await import("../chat-labels");

afterEach(cleanup);

const en = resolveStrings("en");
const zh = resolveStrings("zh");
const none = { aiButtonsHidden: [], aiButtonsAdded: [], aiTranslateTo: "" };

/** A skill as list_skills gives it. */
function skill(name: string, more: object = {}) {
  return {
    name,
    description: "",
    category: null,
    invocation: "both" as const,
    source: "global" as const,
    overridesBuiltin: false,
    modes: ["write" as const],
    aliases: {},
    ...more,
  };
}

describe("the AI's one-click buttons", () => {
  it("offers the common asks on a selection, in the UI language", () => {
    const sent: string[] = [];
    const buttons = aiButtons(en, "en", none, []);
    const items = aiPresetItems(buttons, en, "en", "", (p) =>
      sent.push(p.text),
    );
    expect(items.map((i) => i.label)).toEqual([
      "Polish",
      "Shorten",
      "Expand",
      "Proofread",
      "Summarize",
      "Translate",
    ]);
    items[1].onSelect();
    expect(sent[0]).toMatch(/^Shorten the selected text/);
    expect(aiButtons(zh, "zh", none, [])[0].label).toBe("润色");
  });

  it("leaves out the presets hidden, and adds skills after them in their order", () => {
    const skills = [
      skill("outline", {
        category: "write",
        modes: ["review", "write"],
        labels: { zh: { label: "列提纲", hint: "" } },
      }),
      skill("rhyme"),
      skill("asleep", { off: true }),
    ];
    const buttons = aiButtons(
      zh,
      "zh",
      {
        aiButtonsHidden: ["polish", "expand"],
        aiButtonsAdded: ["rhyme", "gone", "asleep", "outline"],
        aiTranslateTo: "",
      },
      skills,
    );
    expect(buttons.map((b) => b.id)).toEqual([
      "tighten",
      "proofread",
      "summarize",
      "translate",
      "rhyme",
      "outline",
    ]);
    const outline = buttons[5];
    // Its own label, its category's icon, the first mode it works in.
    expect([outline.label, outline.icon, outline.mode]).toEqual([
      "列提纲",
      "write",
      "review",
    ]);
    expect(buttons[4]).toMatchObject({ label: "rhyme", icon: "skill" });
  });

  it("shows at most eight", () => {
    const names = ["a", "b", "c", "d"];
    const buttons = aiButtons(
      en,
      "en",
      { ...none, aiButtonsAdded: names },
      names.map((n) => skill(n)),
    );
    expect(buttons.map((b) => b.id).slice(5)).toEqual(["translate", "a", "b"]);
    expect(presets.roomForAiButton({ ...none, aiButtonsAdded: ["a"] })).toBe(
      true,
    );
    expect(
      presets.roomForAiButton({ ...none, aiButtonsAdded: ["a", "b"] }),
    ).toBe(false);
  });

  it("switches a preset by hiding it and a skill by adding it last", () => {
    const { setAiButton, isAiButton } = presets;
    const hidden = setAiButton(none, "proofread", false);
    expect(hidden).toEqual({ aiButtonsHidden: ["proofread"] });
    expect(isAiButton({ ...none, ...hidden }, "proofread")).toBe(false);
    const both = { ...none, aiButtonsAdded: ["b"] };
    expect(setAiButton(both, "a", true)).toEqual({
      aiButtonsAdded: ["b", "a"],
    });
    expect(setAiButton(both, "b", false)).toEqual({ aiButtonsAdded: [] });
    expect(isAiButton(both, "b")).toBe(true);
  });

  it("asks on the selection, the whole document or the caret's section", () => {
    const [polish] = aiButtons(en, "en", none, []);
    const text = (scope: Parameters<typeof buttonPreset>[1]) =>
      buttonPreset(polish, scope, en, "en", "").text;
    expect(text({ kind: "selection", chars: 3 })).toMatch(
      /^Polish the selected text:/,
    );
    expect(text({ kind: "document" })).toMatch(/^Polish the whole document:/);
    expect(text({ kind: "section", heading: "Methods" })).toMatch(
      /^Polish the section “Methods”:/,
    );
    expect(text({ kind: "section", heading: null })).toMatch(
      /^Polish the opening, before the first heading:/,
    );
    const [zhPolish] = aiButtons(zh, "zh", none, []);
    expect(buttonPreset(zhPolish, { kind: "document" }, zh, "zh", "")).toEqual({
      skill: null,
      mode: "write",
      text: "润色全文：更清楚、更通顺，保留原意和语气。",
    });
  });

  it("translates into the language kept, and names it on the button", () => {
    const kept = { ...none, aiTranslateTo: "en" };
    const translate = aiButtons(zh, "zh", kept, []).at(-1)!;
    expect(translate.pickLanguage).toBe(true);
    expect(translate.label).toMatch(/^翻译成英/);
    const asked = buttonPreset(translate, { kind: "document" }, zh, "zh", "en");
    expect(asked.text).toMatch(/^把全文翻译成英/);
    // None kept yet: the interface's own language.
    const first = aiButtons(en, "en", none, []).at(-1)!;
    expect(first.label).toBe("Translate");
    expect(
      buttonPreset(first, { kind: "document" }, en, "en", "").text,
    ).toMatch(/^Translate the whole document into English/);
  });

  it("sends a skill's button as its /name on the scope", () => {
    const [, , , , , , rhyme] = aiButtons(
      en,
      "en",
      { ...none, aiButtonsAdded: ["rhyme"] },
      [skill("rhyme")],
    );
    const preset = buttonPreset(rhyme, { kind: "document" }, en, "en", "");
    expect(presetMessage(preset, [{ name: "rhyme" }])).toBe(
      "/rhyme Use it on the whole document.",
    );
  });

  it("acts on the caret's section only in a long document with headings", () => {
    const long = LONG_DOCUMENT_UNITS + 1;
    const facts = (units: number, headings = true) => ({
      units,
      headings,
      section: "B",
    });
    expect(buttonScope("abc", facts(long))).toEqual({
      kind: "selection",
      chars: 3,
    });
    expect(buttonScope(null, facts(100))).toEqual({ kind: "document" });
    expect(buttonScope(null, facts(long))).toEqual({
      kind: "section",
      heading: "B",
    });
    expect(buttonScope(null, facts(long, false))).toEqual({ kind: "document" });
    expect(buttonScope(null, null)).toEqual({ kind: "document" });
  });

  it("says over the buttons what a click acts on", () => {
    expect(scopeLine(zh, "zh", { kind: "selection", chars: 12 })).toBe(
      "对选中的 12 字",
    );
    expect(scopeLine(zh, "zh", { kind: "document" })).toBe("对全文");
    expect(scopeLine(zh, "zh", { kind: "section", heading: "x" })).toBe(
      "对当前这一节",
    );
    expect(scopeLine(en, "en", { kind: "selection", chars: 1 })).toBe(
      "On the 1 selected character",
    );
  });

  it("counts a document as the request budgets it, CJK as three", () => {
    expect(charUnits("abc")).toBe(3);
    expect(charUnits("写作")).toBe(6);
    expect(charUnits("a😀")).toBe(2);
  });

  it("presses a button with its number key, not while typing", () => {
    expect(buttonAtKey("1", 6, false)).toBe(0);
    expect(buttonAtKey("6", 6, false)).toBe(5);
    expect(buttonAtKey("7", 6, false)).toBeNull();
    expect(buttonAtKey("0", 6, false)).toBeNull();
    expect(buttonAtKey("a", 6, false)).toBeNull();
    expect(buttonAtKey("2", 6, true)).toBeNull();
  });

  it("names its skill as the / menu would, only where it is installed", () => {
    const preset = { skill: "tighten", mode: "write" as const, text: "Cut." };
    expect(presetMessage(preset, [{ name: "tighten" }])).toBe("/tighten Cut.");
    expect(presetMessage(preset, [{ name: "proofread" }])).toBe("Cut.");
  });

  function quickAsk(onSend: OnSend) {
    const labels = chatLabels(resolveStrings("en"), "en");
    render(
      <ChatComposer
        docPath={null}
        workspaceRoot={null}
        conversation="c1"
        selectedText="Some words"
        busy={false}
        labels={labels}
        defaultMode="write"
        compact
        onSend={onSend}
        onStop={() => {}}
        onEscape={() => {}}
      />,
    );
  }

  it("sends a preset from Quick Ask at once, its skill loaded, in its mode", async () => {
    const onSend = vi.fn<OnSend>();
    quickAsk(onSend);
    void sendPresetInQuickAsk({
      skill: "proofread",
      mode: "review",
      text: "Proofread it.",
    });
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    const [message, , withSelection, options, typed] = onSend.mock.calls[0];
    expect(message).toContain("PROOF");
    expect(message).toContain("Proofread it.");
    expect(withSelection).toBe(true);
    expect(options.mode).toBe("review");
    expect(typed).toBe("/proofread Proofread it.");
  });

  it("waits for Quick Ask to come up, and sends only the words without the skill", async () => {
    const asked = sendPresetInQuickAsk({
      skill: "tighten",
      mode: "write",
      text: "Shorten it.",
    });
    const onSend = vi.fn<OnSend>();
    quickAsk(onSend);
    await asked;
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend.mock.calls[0][0]).toBe("Shorten it.");
    expect(onSend.mock.calls[0][3].mode).toBe("write");
  });

  it("sends a panel button through the composer's handle, with no selection", async () => {
    const onSend = vi.fn<OnSend>();
    const handle = createRef<ChatComposerHandle>();
    render(
      <ChatComposer
        handle={handle}
        docPath={null}
        workspaceRoot={null}
        conversation="c2"
        selectedText={null}
        busy={false}
        labels={chatLabels(en, "en")}
        defaultMode="write"
        onSend={onSend}
        onStop={() => {}}
        onEscape={() => {}}
      />,
    );
    const [, , , proofread] = aiButtons(en, "en", none, []);
    act(() =>
      handle.current!.sendPreset(
        buttonPreset(proofread, { kind: "document" }, en, "en", ""),
      ),
    );
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    const [message, , , options, typed] = onSend.mock.calls[0];
    expect(message).toContain("PROOF");
    expect(options.mode).toBe("review");
    expect(typed).toMatch(/^\/proofread Proofread the whole document:/);
  });
});
