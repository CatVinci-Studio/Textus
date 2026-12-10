import { PLAYGROUND_EXAMPLE_DELAY_MS } from "../../../platform/utils/timing";
import type { PlaygroundAction } from "./ask";
import type { PlaygroundAnswer, PlaygroundRequest } from "./turns";

/** A block of a sample as it is written there, and what each rewriting
 *  action makes of it (an action left out leaves the block alone). */
interface ExampleBlock {
  was: string;
  polish?: string;
  shorten?: string;
  translate?: string;
}

/**
 * The playground's AI: the answers kept for one sample document, written
 * ahead and shown as a model's would be. No model runs behind the page.
 */
export interface Example {
  /** The sample's blocks, in its order. */
  blocks: ExampleBlock[];
  /** What Expand adds, after the block at this index. */
  expand: { after: number; text: string };
  /** What Proofread finds, each on the block at its index. */
  slips: {
    block: number;
    anchor?: string;
    comment: string;
    suggestion?: string;
  }[];
  summary: string;
}

type Rewrite = "polish" | "shorten" | "translate";

const REWRITES: Partial<Record<PlaygroundAction, Rewrite>> = {
  polish: "polish",
  shorten: "shorten",
  translate: "translate",
};

/** The samples' examples, fetched with the first ask. */
async function examples(): Promise<Example[]> {
  const [zh, en] = await Promise.all([
    import("./examples/zh"),
    import("./examples/en"),
  ]);
  return [zh.zhExample, en.enExample];
}

/** Each of the example's blocks the request holds as written, by its
 *  index there, as the request's id for it. */
function held(
  example: Example,
  request: PlaygroundRequest,
): Map<number, string> {
  const ids = new Map<number, string>();
  example.blocks.forEach(({ was }, i) => {
    const block = request.blocks.find((b) => b.markdown.trim() === was);
    if (block) ids.set(i, block.id);
  });
  return ids;
}

/** What `example` answers `request` with on the blocks `ids` holds. */
function answerFrom(
  example: Example,
  action: PlaygroundAction,
  ids: Map<number, string>,
): PlaygroundAnswer {
  const answer: PlaygroundAnswer = { reply: "", edits: [], comments: [] };
  const rewrite = REWRITES[action];
  if (rewrite)
    for (const [i, block] of ids) {
      const text = example.blocks[i][rewrite];
      if (text) answer.edits.push({ action: "replace", block, text });
    }
  const after = ids.get(example.expand.after);
  if (action === "expand" && after)
    answer.edits.push({
      action: "insert_after",
      block: after,
      text: example.expand.text,
    });
  if (action === "proofread")
    for (const { block, ...slip } of example.slips) {
      const id = ids.get(block);
      if (id) answer.comments.push({ block: id, ...slip });
    }
  if (action === "summarize") answer.reply = example.summary;
  return answer;
}

const empty = (a: PlaygroundAnswer) =>
  !a.reply && !a.edits.length && !a.comments.length;

/**
 * The example answer to `request`, after a moment as a model would take:
 * null when its blocks aren't a sample's as written (the visitor's own
 * text, a sample already changed), which no example was written for.
 */
export async function exampleAnswer(
  request: PlaygroundRequest,
  signal?: AbortSignal,
  from: () => Promise<Example[]> = examples,
): Promise<PlaygroundAnswer | null> {
  const all = await from();
  await new Promise((resolve) =>
    setTimeout(resolve, PLAYGROUND_EXAMPLE_DELAY_MS),
  );
  signal?.throwIfAborted();
  for (const example of all) {
    const ids = held(example, request);
    if (!ids.size) continue;
    const answer = answerFrom(example, request.action, ids);
    if (!empty(answer)) return answer;
  }
  return null;
}
