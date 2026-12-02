// @vitest-environment jsdom

import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installTestLocalStorage } from "../../../dev/test-local-storage";
import type { ChatComposerProps } from "../composer-types";

type OnSend = ChatComposerProps["onSend"];

// The workspace has the built-in Proofread, not the market's Tighten.
vi.mock("../../../platform/ipc", async () => {
  const actual = await vi.importActual<typeof import("../../../platform/ipc")>(
    "../../../platform/ipc",
  );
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
const { aiPresetItems, presetMessage } = await import("./ai-presets");
const { resolveStrings } = await import("../../../i18n/strings");
const { chatLabels } = await import("../chat-labels");

afterEach(cleanup);

describe("the editor menu's Textus AI presets", () => {
  it("offers the common asks on a selection, in the UI language", () => {
    const sent: string[] = [];
    const items = aiPresetItems(resolveStrings("en"), (p) => sent.push(p.text));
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
    expect(aiPresetItems(resolveStrings("zh"), () => {})[0].label).toBe("润色");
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
});
