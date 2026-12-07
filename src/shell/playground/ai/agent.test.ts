import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveStrings } from "../../../platform/i18n/strings";
import { AI_CANCELLED } from "../../../platform/ipc-ai-types";
import { cancelPlaygroundMessage, playgroundAgentMessage } from "./agent";
import type { exampleAnswer } from "./examples";
import { fill } from "../../../platform/i18n/fill";
import type { PlaygroundRequest } from "./turns";

const en = resolveStrings("en");
const blocks = [{ id: "p1", markdown: "A wordy line.", kind: "paragraph" }];

function run(message: string, ask: typeof exampleAnswer, requestId = "r1") {
  const events: unknown[] = [];
  const done = playgroundAgentMessage(
    {
      request: { message, blocks, requestId, uiLanguage: "de" },
      onEvent: { onmessage: (e) => events.push(e) },
    },
    en,
    ask,
  );
  return { done, events };
}

afterEach(() => vi.useRealTimers());

describe("playgroundAgentMessage", () => {
  it("sends a preset's action with the blocks and the UI language", async () => {
    const asked: PlaygroundRequest[] = [];
    const { done, events } = run(en.aiPresetPolishAsk, async (request) => {
      asked.push(request);
      return {
        reply: "Done.",
        edits: [{ action: "replace", block: "p1", text: "A line." }],
        comments: [],
      };
    });
    const turns = await done;
    expect(asked).toEqual([
      {
        action: "polish",
        lang: "de",
        blocks: [{ id: "p1", markdown: "A wordy line." }],
      },
    ]);
    expect(turns.map((t) => t.kind)).toEqual([
      "User",
      "ToolCall",
      "ToolResult",
      "Assistant",
    ]);
    expect(events[0]).toEqual({ type: "thinking", text: "" });
    const said = events
      .flatMap((e) =>
        (e as { type: string }).type === "delta"
          ? [(e as { text: string }).text]
          : [],
      )
      .join("");
    // The reply, then the line saying it is an example.
    expect(said).toBe(`Done.\n\n${en.playgroundExampleNote}`);
  });

  it("answers free chat itself, saying what the playground runs", async () => {
    const ask = vi.fn();
    const turns = await run("Tell me a joke", ask).done;
    expect(ask).not.toHaveBeenCalled();
    expect(turns[1]).toEqual({
      kind: "Assistant",
      text: fill(en.playgroundChatReply, { name: "AI draft" }),
    });
    expect(en.playgroundChatReply).toContain("https://textus.md");
  });

  it("answers a skill it can't run with its name", async () => {
    const turns = await run("/theme dark", vi.fn()).done;
    expect(turns[1]).toMatchObject({ text: expect.stringContaining("/theme") });
  });

  it("says so when no example was written for the text", async () => {
    const turns = await run(en.aiPresetPolishAsk, async () => null).done;
    expect(turns).toEqual([
      expect.objectContaining({ kind: "User" }),
      {
        kind: "Assistant",
        text: fill(en.playgroundExampleOnly, { name: "AI draft" }),
      },
    ]);
  });

  it("stops when cancelled", async () => {
    const { done } = run(
      en.aiPresetPolishAsk,
      (_request, signal) =>
        new Promise((_resolve, reject) =>
          signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
      "r2",
    );
    expect(cancelPlaygroundMessage("r2")).toBe(true);
    await expect(done).rejects.toBe(AI_CANCELLED);
    expect(cancelPlaygroundMessage("r2")).toBe(false);
  });
});
