import { parsePartialToolArgs } from "../chat/partial-tool-args";
import { withoutCitationMarkers } from "../citation-markers";
import { hunksText, type SentenceFeed, type StreamOp } from "./sentence-stream";
import type { SentenceHunk } from "./sentence-diff";
import { draftPictureProposal } from "./generated-images";
import {
  resolveBlockTarget,
  type SentBlock,
} from "../../../editor/markdown/doc-blocks";
import type { PartialString } from "../chat/partial-tool-args";
import { parseProposal } from "../chat/proposal";
import type { EditProposal } from "../types";

/** The writing-phase state machine for streamed proposal calls. A stop keeps
 *  what streamed, made decidable; a failure discards it, as Retry would
 *  duplicate it. */
export interface ProposalStreamEffects {
  /** First moment the draft can be located: show it as a streaming
   *  (un-decidable) preview at its anchor. */
  place(callId: string, proposal: EditProposal): void;
  /** Text for the typewriter so far; `done` lets the reveal settle. `final`
   *  (default with `done`): the call's own arguments are in, which the
   *  preview needs before it is decidable. */
  feed(
    callId: string,
    text: string,
    done: boolean,
    final?: boolean,
    /** A rewrite by sentences: its changes so far, `text` the run with
     *  the completed ones made. */
    sentences?: SentenceFeed,
  ): void;
  /** A stop froze this draft: re-show it as a final, decidable proposal
   *  carrying the partially streamed text. */
  finalize(callId: string, proposal: EditProposal): void;
  /** Remove the placed preview - this draft must not survive. */
  discard(callId: string): void;
}

interface Draft {
  phase: "drafting" | "revealing";
  args: string;
  /** A generate_image call: its frame shows where it goes, the picture
   *  follows with the completed call. */
  picture?: boolean;
  /** A propose_edit's place, as the backend placed it (editPlace). */
  proposal?: EditProposal;
  /** Its whole new text so far. */
  text: string;
  /** A rewrite by sentences: its changes so far, by their index. */
  ops: StreamOp[];
  /** ...and the run with the completed ones made, as the backend composed it. */
  hunks?: SentenceHunk[];
}

/** A propose_edit placed by the backend (StreamEvent::EditPlace). */
export interface EditPlace {
  callId: string;
  action: string;
  block?: string | null;
  lastBlock?: string | null;
  anchor?: string | null;
  units?: string[] | null;
}

export class ProposalStream {
  private drafts = new Map<string, Draft>();
  /** Completed calls waiting for their result (`result`). */
  private awaiting = new Set<string>();

  constructor(
    private effects: ProposalStreamEffects,
    /** The document's blocks now, so a draft naming its block is placed as
     *  soon as it is named. */
    private documentNow?: () => SentBlock[],
  ) {}

  /** A tool call opened - propose_edit and generate_image enter the
   *  machine. */
  toolStart(callId: string, toolName: string): void {
    // The backend announces a running picture again: the same call, and a
    // fresh draft would leave the placed frame un-discardable.
    if (this.drafts.has(callId)) return;
    const draft = { phase: "drafting" as const, args: "", text: "", ops: [] };
    if (toolName === "propose_edit") this.drafts.set(callId, draft);
    else if (toolName === "generate_image")
      this.drafts.set(callId, { ...draft, picture: true });
  }

  /** A generate_image argument fragment arrived: its frame is placed once
   *  the block it names is known. A propose_edit's own come placed
   *  (`place`, `text`, `op`). */
  argsDelta(callId: string, delta: string): void {
    const draft = this.drafts.get(callId);
    if (!draft?.picture || draft.phase === "revealing") return;
    draft.args += delta;
    const proposal = draftPictureProposal(
      callId,
      byBlock(parsePartialToolArgs(draft.args), this.documentNow?.()),
    );
    if (!proposal) return;
    draft.phase = "revealing";
    this.effects.place(callId, proposal);
    this.effects.feed(callId, proposal.text ?? "", true);
  }

  /** The backend placed a propose_edit: show it there, its text to come. */
  place(event: EditPlace): void {
    const draft = this.drafts.get(event.callId);
    if (!draft || draft.picture || draft.proposal) return;
    const proposal: EditProposal = {
      action: event.action as EditProposal["action"],
      ...(event.block ? { block: event.block } : {}),
      ...(event.lastBlock ? { lastBlock: event.lastBlock } : {}),
      ...(event.anchor ? { anchor: event.anchor } : {}),
      ...(event.units ? { units: event.units } : {}),
      text: event.units ? (event.anchor ?? "") : "",
    };
    draft.proposal = proposal;
    draft.phase = "revealing";
    this.effects.place(event.callId, proposal);
  }

  /** More of a placed edit's whole new text. */
  text(callId: string, delta: string, done: boolean): void {
    const draft = this.drafts.get(callId);
    if (!draft?.proposal) return;
    draft.text += delta;
    // Its text whole, it lands now: the step's turns come only after a
    // reply's last edit.
    this.effects.feed(
      callId,
      withoutCitationMarkers(draft.text, !done),
      done,
      false,
    );
  }

  /** More of one change of an edit by sentences. */
  op(
    callId: string,
    op: {
      index: number;
      from: number;
      to: number;
      delta: string;
      done: boolean;
    },
  ): void {
    const draft = this.drafts.get(callId);
    if (!draft?.proposal?.units) return;
    const known = (draft.ops[op.index] ??= {
      from: op.from,
      to: op.to,
      text: "",
      done: false,
    });
    known.text += op.delta;
    known.done ||= op.done;
    this.feedOps(callId, draft, false);
  }

  /** The backend composed an edit by sentences' completed changes. */
  hunks(callId: string, hunks: SentenceHunk[]): void {
    const draft = this.drafts.get(callId);
    if (!draft?.proposal?.units) return;
    draft.hunks = hunks;
    this.feedOps(callId, draft, false);
  }

  /** A placed edit's arguments are all in: it lands. */
  done(callId: string): void {
    const draft = this.drafts.get(callId);
    if (!draft?.proposal) return;
    if (draft.proposal.units) this.feedOps(callId, draft, true);
    else
      this.effects.feed(
        callId,
        withoutCitationMarkers(draft.text),
        true,
        false,
      );
  }

  private feedOps(callId: string, draft: Draft, whole: boolean) {
    const kept = draft.hunks ? hunksText(draft.hunks) : draft.proposal?.anchor;
    this.effects.feed(callId, kept ?? "", whole, false, sentencesOf(draft));
  }

  /** The completed call's authoritative arguments. Closes the reveal even
   *  for a proposal with no text, or it would never become decidable. */
  finalCall(callId: string, argumentsJson: string): void {
    const draft = this.drafts.get(callId);
    this.drafts.delete(callId);
    this.awaiting.add(callId);
    if (draft?.picture) {
      // The frame goes; the picture's own proposal, placed right after,
      // names another picture. One that made none leaves nothing.
      if (draft.phase === "revealing") this.effects.discard(callId);
      return;
    }
    const proposal = parseProposal(argumentsJson);
    if (!proposal) {
      // Final args that don't validate can never be applied; a preview left
      // behind would sit un-decidable forever.
      if (draft?.phase === "revealing") this.effects.discard(callId);
      return;
    }
    // A rewrite by sentences goes on typing out its changes.
    const sentences = draft && sentencesOf(draft);
    this.effects.feed(callId, proposal.text ?? "", true, true, sentences);
  }

  /** A completed call's result came. One the backend refused may already be
   *  on screen, and goes; the model sends it again, fixed. */
  result(callId: string, refused: boolean): void {
    if (!this.awaiting.delete(callId)) return;
    if (refused) this.effects.discard(callId);
  }

  /** The exchange ended; only interrupted drafts are still here. */
  finish(outcome: "stopped" | "failed"): void {
    for (const [callId, draft] of this.drafts) {
      if (draft.phase !== "revealing") continue; // nothing ever shown
      // A frame whose picture was never asked for has nothing to keep.
      if (draft.picture) {
        this.effects.discard(callId);
        continue;
      }
      const stopped = outcome === "stopped" ? stoppedProposal(draft) : null;
      if (stopped) {
        const sentences = sentencesOf(draft);
        this.effects.feed(callId, stopped.text ?? "", true, true, sentences);
        this.effects.finalize(callId, stopped);
      } else {
        this.effects.discard(callId);
      }
    }
    this.drafts.clear();
  }
}

/** A picture call's fields with its named block resolved, once complete;
 *  until then no anchor, so the frame waits. */
function byBlock(
  fields: Record<string, PartialString>,
  blocks: SentBlock[] | undefined,
): Record<string, PartialString> {
  const { block, anchor, ...rest } = fields;
  if (!block) return fields;
  if (!block.complete || blocks === undefined) return rest;
  const target = resolveBlockTarget(blocks, {
    block: block.value,
    anchor: anchor?.complete ? anchor.value : undefined,
  });
  if (!target?.block) return rest;
  return {
    ...rest,
    block: { value: target.block, complete: true },
    anchor: { value: target.anchor, complete: true },
  };
}

/** What a draft stopped mid-stream proposes: the text that came, or for a
 *  rewrite by sentences the changes that completed. Null when nothing did. */
function stoppedProposal(draft: Draft): EditProposal | null {
  const proposal = draft.proposal;
  if (!proposal) return null;
  if (proposal.units) {
    const hunks = draft.hunks;
    return hunks ? { ...proposal, text: hunksText(hunks), hunks } : null;
  }
  return { ...proposal, text: withoutCitationMarkers(draft.text) };
}

/** A rewrite by sentences' changes as they stand; undefined for whole text. */
function sentencesOf(draft: Draft): SentenceFeed | undefined {
  if (!draft.proposal?.units) return undefined;
  return { ops: draft.ops.filter(Boolean), hunks: draft.hunks };
}
