import { fill } from "../../i18n/fill";
import { DEMO_REVEAL_STEP_MS } from "../../utils/timing";
import type { Strings } from "../../i18n/strings";
import { isLang } from "../../i18n/langs";
import { AI_CANCELLED } from "../../platform/ipc-ai-types";
import type {
  AgentTurn_Serialize as AgentTurn,
  SentBlock_Serialize as SentBlock,
  StreamEvent_Serialize as StreamEvent,
} from "../../platform/bindings/ai-agent";
import { demoAsk } from "./demo-ask";
import { askDemoAi, DemoAiError } from "./demo-endpoint";
import { answerTurns, blocksFor, replyTurns } from "./demo-turns";

/** `ai_agent_message`'s arguments, as far as the demo reads them. */
export interface AgentMessageArgs {
  request?: {
    message?: string;
    blocks?: SentBlock[];
    requestId?: string;
    uiLanguage?: string | null;
  };
  onEvent?: { onmessage?: (event: StreamEvent) => void };
}

/** The reply's words come in this many characters at a time, one step
 *  apart, as a model's stream would. */
const REVEAL_CHARS = 4;

/** Each running request's way to stop it, by request id (ai_cancel). */
const running = new Map<string, AbortController>();

/** Stops a running request; false when none runs by that id. */
export function cancelDemoMessage(requestId: string): boolean {
  const controller = running.get(requestId);
  controller?.abort();
  return !!controller;
}

/** Sends the reply's words as deltas, then answers with the turns. */
function reveal(
  send: (event: StreamEvent) => void,
  turns: AgentTurn[],
  signal?: AbortSignal,
): Promise<AgentTurn[]> {
  const last = turns[turns.length - 1];
  const text = last?.kind === "Assistant" ? last.text : "";
  return new Promise((resolve, reject) => {
    let sent = 0;
    const step = () => {
      if (signal?.aborted) return reject(AI_CANCELLED);
      if (sent >= text.length) return resolve(turns);
      const next = Math.min(sent + REVEAL_CHARS, text.length);
      send({ type: "delta", text: text.slice(sent, next) });
      sent = next;
      setTimeout(step, DEMO_REVEAL_STEP_MS);
    };
    step();
  });
}

/**
 * The demo's `ai_agent_message`: a one-click action goes to the demo's
 * endpoint and comes back as the edits and comments the panel shows; any
 * other message is answered here, saying what the demo runs. Rejects with
 * the line to show, or AI_CANCELLED once stopped.
 */
export async function demoAgentMessage(
  args: AgentMessageArgs,
  t: Strings,
  ask = askDemoAi,
): Promise<AgentTurn[]> {
  const { message = "", blocks = [], requestId = "" } = args.request ?? {};
  const send = (event: StreamEvent) => args.onEvent?.onmessage?.(event);
  const ui = args.request?.uiLanguage;
  const asked = demoAsk(message, t, isLang(ui) ? ui : "en");
  if (asked.kind === "chat")
    return reveal(send, replyTurns(message, t.webDemoChatReply));
  if (asked.kind === "skill")
    return reveal(
      send,
      replyTurns(message, fill(t.webDemoSkillReply, { name: asked.name })),
    );
  const controller = new AbortController();
  running.set(requestId, controller);
  send({ type: "thinking", text: "" });
  try {
    const answer = await ask(
      {
        action: asked.action,
        lang: ui || "en",
        ...(asked.to ? { to: asked.to } : {}),
        blocks: blocksFor(asked.selection, blocks),
      },
      controller.signal,
    );
    return await reveal(
      send,
      answerTurns(message, answer, blocks),
      controller.signal,
    );
  } catch (err) {
    if (controller.signal.aborted) throw AI_CANCELLED;
    throw t[err instanceof DemoAiError ? err.text : "webDemoErrorUpstream"];
  } finally {
    running.delete(requestId);
  }
}
