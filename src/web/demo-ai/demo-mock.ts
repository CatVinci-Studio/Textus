import { DEMO_MOCK_DELAY_MS } from "../../utils/timing";
import type { DemoAnswer, DemoRequest } from "./demo-turns";

/** Wordy phrases the stand-in cuts, as a polish might. */
const WORDY: [RegExp, string][] = [
  [/在这种情况下的时候，/g, ""],
  [/总的来说，/g, ""],
  [/来来回回/g, ""],
  [/也是需要被考虑进去的一个方面/g, "也要考虑"],
  [/In terms of the situation regarding /g, "On "],
  [/due to the fact that/g, "because"],
  [/ in an effective manner/g, ""],
];

/** A plausible answer with no endpoint behind it (VITE_DEMO_AI_URL=mock,
 *  dev only): an edit of the first paragraph that reads differently, a
 *  comment for a proofread, a few words for a summary. */
export async function mockAnswer(
  request: DemoRequest,
  signal?: AbortSignal,
): Promise<DemoAnswer> {
  await new Promise((resolve) => setTimeout(resolve, DEMO_MOCK_DELAY_MS));
  signal?.throwIfAborted();
  const prose = request.blocks.filter((b) => !/^[#>|`-]/.test(b.markdown));
  const first = prose[0] ?? request.blocks[0];
  const none: DemoAnswer = { reply: "", edits: [], comments: [] };
  if (!first) return { ...none, reply: "(mock) Nothing to work on." };
  if (request.action === "summarize")
    return { ...none, reply: `(mock) ${first.markdown.slice(0, 60)}…` };
  if (request.action === "proofread")
    return {
      ...none,
      reply: "(mock) One thing to look at.",
      comments: [
        {
          block: first.id,
          comment: "(mock) This sentence could be tighter.",
          suggestion: tidy(first.markdown),
        },
      ],
    };
  return {
    reply: `(mock) ${request.action}: one paragraph changed.`,
    edits: [
      {
        action: "replace",
        block: first.id,
        text: tidy(first.markdown),
        reason: "(mock) Cut the wordy phrases.",
      },
    ],
    comments: [],
  };
}

function tidy(text: string): string {
  const cut = WORDY.reduce((t, [re, by]) => t.replace(re, by), text);
  return cut === text ? `${text} (mock)` : cut;
}
