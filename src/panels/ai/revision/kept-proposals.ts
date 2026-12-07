import type { EditProposal } from "../types";
import { generatedIdsIn } from "./generated-images";
import type { SelectionTarget } from "./pending-place";
import type { PendingPreview } from "./pending-types";

/** Undecided proposals kept with the document and offered again on open.
 *  Each comes back only while its blocks still read as they did. */

/** 2 since inline code holds its backticks: a document's positions moved,
 *  so an older app must not read these, and what version 1 kept comes back
 *  only where it still reads the same (`document` unknown). */
export const KEPT_VERSION = 2;
const READABLE = new Set([1, KEPT_VERSION]);

interface KeptProposal {
  callId: string;
  proposal: EditProposal;
  /** What replace_selection or insert_at_cursor wrote to. */
  target?: SelectionTarget;
  /** The writer's call on each of its sentences so far. */
  takes?: (boolean | null)[];
}

interface KeptProposals {
  version: number;
  /** A hash of the document's markdown when they were kept: where a
   *  position-bound proposal may come back. */
  document: number;
  proposals: KeptProposal[];
}

/** Whether a proposal in the document can be kept: decidable, and each of
 *  its pictures made. */
export function keepable(
  preview: PendingPreview,
  made: (id: string) => boolean,
): boolean {
  return (
    !preview.streaming &&
    generatedIdsIn(preview.proposal.text ?? "").every(made)
  );
}

/** The pictures the kept proposals show, for the backend to keep. */
export function picturesOf(kept: KeptProposals | null): string[] {
  return (kept?.proposals ?? []).flatMap((p) =>
    generatedIdsIn(p.proposal.text ?? ""),
  );
}

/** What to keep of the document's proposals, or null when nothing is left
 *  to decide. `selectionMarkdown` reads a range of the document as it is. */
export function keptFrom(
  previews: PendingPreview[],
  document: () => number,
  selectionMarkdown: (from: number, to: number) => string,
  made: (id: string) => boolean,
): KeptProposals | null {
  const proposals = previews
    .filter((p) => keepable(p, made))
    .map((p): KeptProposal => {
      const kept: KeptProposal = { callId: p.callId, proposal: p.proposal };
      if (p.proposal.action === "replace_selection")
        kept.target = {
          range: { from: p.from, to: p.to },
          selectionMarkdown: selectionMarkdown(p.from, p.to),
        };
      else if (p.proposal.action === "insert_at_cursor")
        kept.target = { range: null, selectionMarkdown: null, cursor: p.from };
      const takes = p.sentences?.changes.map((c) => c.take);
      if (takes?.some((take) => take !== null)) kept.takes = takes;
      return kept;
    });
  return proposals.length > 0
    ? { version: KEPT_VERSION, document: document(), proposals }
    : null;
}

/** What was kept, if it reads as this version wrote it. */
export function readKept(value: unknown): KeptProposals | null {
  if (typeof value !== "object" || value === null) return null;
  const kept = value as Partial<KeptProposals>;
  if (!READABLE.has(kept.version ?? 0) || !Array.isArray(kept.proposals))
    return null;
  const proposals = kept.proposals.filter(
    (p): p is KeptProposal =>
      typeof p?.callId === "string" && typeof p.proposal?.action === "string",
  );
  return {
    version: KEPT_VERSION,
    document:
      kept.version === KEPT_VERSION && typeof kept.document === "number"
        ? kept.document
        : -1,
    proposals,
  };
}

/** The kept proposals that may come back to the document as it reads now
 *  (`document`, its hash): one bound to a position, to the same document -
 *  or, the document edited elsewhere since, while the passage it was made
 *  on still reads the same where it was (`reads` a range, as Markdown). */
export function restorable(
  kept: KeptProposals,
  document: number,
  reads: (from: number, to: number) => string | null,
): KeptProposal[] {
  return kept.proposals.filter((p) => {
    if (!p.target || kept.document === document) return true;
    const { range, selectionMarkdown } = p.target;
    return (
      !!range &&
      selectionMarkdown !== null &&
      reads(range.from, range.to) === selectionMarkdown
    );
  });
}
