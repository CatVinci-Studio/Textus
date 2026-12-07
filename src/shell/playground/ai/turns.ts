import type {
  AgentTurn_Serialize as AgentTurn,
  SentBlock_Serialize as SentBlock,
} from "../../../platform/bindings/ai-agent";
import type { PlaygroundAction } from "./ask";

/** What the playground's AI answers with (playground-examples.ts): the edits and
 *  comments a model's tool calls would carry, and its reply. */
export interface PlaygroundAnswer {
  reply: string;
  edits: {
    action: "replace" | "insert_before" | "insert_after" | "delete";
    block: string;
    last_block?: string;
    text?: string;
    reason?: string;
  }[];
  comments: {
    block: string;
    anchor?: string;
    comment: string;
    suggestion?: string;
  }[];
}

/** What an answer is asked for: the action and the blocks it works on. */
export interface PlaygroundRequest {
  action: PlaygroundAction;
  lang: string;
  /** The language a translation goes into, when it isn't `lang`. */
  to?: string;
  blocks: { id: string; markdown: string }[];
}

/** The blocks an action on `selection` works on: those the selection
 *  touches, else (nothing selected, or a selection the blocks don't hold
 *  as written) every block with text. */
export function blocksFor(
  selection: string | null,
  blocks: readonly SentBlock[],
): { id: string; markdown: string }[] {
  const written = blocks
    .filter((b) => b.markdown.trim())
    .map(({ id, markdown }) => ({ id, markdown }));
  const parts = (selection ?? "")
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (!parts.length) return written;
  const touched = written.filter((b) =>
    parts.some(
      (part) => b.markdown.includes(part) || part.includes(b.markdown.trim()),
    ),
  );
  return touched.length ? touched : written;
}

/** The text a run of blocks holds, from `block` to `last` (or that one
 *  alone), as the backend quotes it in a settled edit's `anchor`. */
function runText(
  blocks: readonly SentBlock[],
  block: string,
  last?: string,
): string | null {
  const from = blocks.findIndex((b) => b.id === block);
  if (from < 0) return null;
  const to = last ? blocks.findIndex((b) => b.id === last) : from;
  return blocks
    .slice(from, Math.max(from, to) + 1)
    .map((b) => b.markdown)
    .join("\n\n");
}

/**
 * The answer as the turns `ai_agent_message` resolves with: each edit and
 * comment a call of its own with its result, as the backend settles a
 * list call (ai/agent/lists.rs), the reply last.
 */
export function answerTurns(
  message: string,
  answer: PlaygroundAnswer,
  blocks: readonly SentBlock[],
): AgentTurn[] {
  const turns: AgentTurn[] = [{ kind: "User", text: message, images: [] }];
  const call = (id: string, name: string, args: object, output: string) => {
    turns.push(
      { kind: "ToolCall", call_id: id, name, arguments: JSON.stringify(args) },
      { kind: "ToolResult", call_id: id, output, refused: false },
    );
  };
  answer.edits.forEach((edit, n) => {
    const anchor = runText(blocks, edit.block, edit.last_block);
    if (anchor === null) return;
    call(
      `playground-edit#${n}`,
      "propose_edit",
      { ...edit, anchor },
      "Edit proposed",
    );
  });
  answer.comments.forEach((comment, n) => {
    const block = runText(blocks, comment.block);
    if (block === null) return;
    const anchor =
      comment.anchor && block.includes(comment.anchor) ? comment.anchor : block;
    call(
      `playground-comment#${n}`,
      "add_comment",
      { ...comment, anchor },
      "Comment added",
    );
  });
  turns.push({ kind: "Assistant", text: answer.reply });
  return turns;
}

/** A reply with no calls: the playground's own answers (a free chat, a skill it
 *  can't run). */
export function replyTurns(message: string, reply: string): AgentTurn[] {
  return [
    { kind: "User", text: message, images: [] },
    { kind: "Assistant", text: reply },
  ];
}
