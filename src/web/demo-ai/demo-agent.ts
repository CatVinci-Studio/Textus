import { fill } from "../../i18n/fill";
import { DEMO_REVEAL_STEP_MS } from "../../utils/timing";
import type { Strings } from "../../i18n/strings";
import { isLang, type Lang } from "../../i18n/langs";
import { AI_CANCELLED } from "../../platform/ipc-ai-types";
import type {
  AgentTurn_Serialize as AgentTurn,
  SentBlock_Serialize as SentBlock,
  StreamEvent_Serialize as StreamEvent,
} from "../../platform/bindings/ai-agent";
import { demoAsk } from "./demo-ask";
import { exampleAnswer } from "./demo-examples";
import { aiSampleName } from "../samples";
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
 * The demo's `ai_agent_message`: a one-click action is answered with the
 * example written for the sample it is asked on, as the edits and comments
 * the panel shows; anything else (free chat, a skill, text no example was
 * written for) is answered with what the demo's AI is. Rejects with
 * AI_CANCELLED once stopped.
 */
export async function demoAgentMessage(
  args: AgentMessageArgs,
  t: Strings,
  answerOf = exampleAnswer,
): Promise<AgentTurn[]> {
  const { message = "", blocks = [], requestId = "" } = args.request ?? {};
  const send = (event: StreamEvent) => args.onEvent?.onmessage?.(event);
  const said = args.request?.uiLanguage;
  const ui: Lang = isLang(said) ? said : "en";
  const name = aiSampleName(ui);
  const asked = demoAsk(message, t, ui);
  if (asked.kind === "chat")
    return reveal(
      send,
      replyTurns(message, fill(t.webDemoChatReply, { name })),
    );
  if (asked.kind === "skill")
    return reveal(
      send,
      replyTurns(message, fill(t.webDemoSkillReply, { name: asked.name })),
    );
  const controller = new AbortController();
  running.set(requestId, controller);
  send({ type: "thinking", text: "" });
  try {
    const answer = await answerOf(
      {
        action: asked.action,
        lang: ui,
        ...(asked.to ? { to: asked.to } : {}),
        blocks: blocksFor(asked.selection, blocks),
      },
      controller.signal,
    );
    const turns = answer
      ? answerTurns(
          message,
          {
            ...answer,
            reply: [answer.reply, t.webDemoExampleNote]
              .filter(Boolean)
              .join("\n\n"),
          },
          blocks,
        )
      : replyTurns(message, fill(t.webDemoExampleOnly, { name }));
    return await reveal(send, turns, controller.signal);
  } catch (err) {
    if (controller.signal.aborted) throw AI_CANCELLED;
    throw err;
  } finally {
    running.delete(requestId);
  }
}
