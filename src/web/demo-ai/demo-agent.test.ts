import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveStrings } from "../../i18n/strings";
import { AI_CANCELLED } from "../../platform/ipc-ai-types";
import { cancelDemoMessage, demoAgentMessage } from "./demo-agent";
import { askDemoAi, DemoAiError, errorText } from "./demo-endpoint";
import type { DemoRequest } from "./demo-turns";

const en = resolveStrings("en");
const blocks = [{ id: "p1", markdown: "A wordy line.", kind: "paragraph" }];

function run(message: string, ask: typeof askDemoAi, requestId = "r1") {
  const events: unknown[] = [];
  const done = demoAgentMessage(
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

describe("demoAgentMessage", () => {
  it("sends a preset's action with the blocks and the UI language", async () => {
    const asked: DemoRequest[] = [];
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
    expect(said).toBe("Done.");
  });

  it("answers free chat itself, saying what the demo runs", async () => {
    const ask = vi.fn();
    const turns = await run("Tell me a joke", ask).done;
    expect(ask).not.toHaveBeenCalled();
    expect(turns[1]).toEqual({ kind: "Assistant", text: en.webDemoChatReply });
    expect(en.webDemoChatReply).toContain("https://textus.md");
  });

  it("answers a skill it can't run with its name", async () => {
    const turns = await run("/theme dark", vi.fn()).done;
    expect(turns[1]).toMatchObject({ text: expect.stringContaining("/theme") });
  });

  it("turns the endpoint's refusal into its plain line", async () => {
    const { done } = run(en.aiPresetPolishAsk, async () => {
      throw new DemoAiError("webDemoErrorLimit");
    });
    await expect(done).rejects.toBe(en.webDemoErrorLimit);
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
    expect(cancelDemoMessage("r2")).toBe(true);
    await expect(done).rejects.toBe(AI_CANCELLED);
    expect(cancelDemoMessage("r2")).toBe(false);
  });
});

describe("the demo endpoint", () => {
  const request: DemoRequest = { action: "proofread", lang: "en", blocks: [] };
  const answering = (status: number, body: unknown) =>
    vi.fn<typeof fetch>(
      async () => new Response(JSON.stringify(body), { status }),
    );

  it("posts the request as JSON and reads the answer", async () => {
    const send = answering(200, {
      ok: true,
      reply: "One typo.",
      comments: [{ block: "p1", comment: "typo" }],
      remaining: 4,
    });
    const answer = await askDemoAi(request, undefined, "/demo/ai", send);
    expect(answer).toEqual({
      reply: "One typo.",
      edits: [],
      comments: [{ block: "p1", comment: "typo" }],
    });
    const [url, init] = send.mock.calls[0];
    expect(url).toBe("/demo/ai");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual(request);
  });

  it("names each error code's line, the unknown as no answer", async () => {
    for (const [code, key] of [
      ["limit", "webDemoErrorLimit"],
      ["budget", "webDemoErrorBudget"],
      ["too_long", "webDemoErrorTooLong"],
      ["blocked", "webDemoErrorBlocked"],
      ["upstream", "webDemoErrorUpstream"],
      ["bad_request", "webDemoErrorUpstream"],
    ])
      await expect(
        askDemoAi(
          request,
          undefined,
          "/demo/ai",
          answering(429, { ok: false, error: code }),
        ),
      ).rejects.toMatchObject({ text: key });
    expect(errorText(undefined)).toBe("webDemoErrorUpstream");
  });

  it("reads a network failure as no answer", async () => {
    const send = vi.fn<typeof fetch>(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(
      askDemoAi(request, undefined, "/demo/ai", send),
    ).rejects.toMatchObject({
      text: "webDemoErrorUpstream",
    });
  });
});
