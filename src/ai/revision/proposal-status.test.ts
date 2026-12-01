import { describe, expect, it } from "vitest";
import {
  annotateProposalStatuses,
  isRefusal,
  refusedProposalIds,
  withOutcomes,
} from "./proposal-status";
import { STOPPED_TOOL_RESULT } from "../chat/cancelled-turns";
import type { AgentTurn } from "../types";

describe("refusedProposalIds", () => {
  const turns: AgentTurn[] = [
    {
      kind: "ToolCall",
      call_id: "ok",
      name: "propose_edit",
      arguments: '{"action":"replace","anchor":"a","text":"b"}',
    },
    {
      kind: "ToolResult",
      call_id: "ok",
      output: "Edit proposed.",
      refused: false,
    },
    {
      kind: "ToolCall",
      call_id: "cut",
      name: "propose_edit",
      arguments: '{"action":"replace","anchor":"a","text":"due"}',
    },
    {
      kind: "ToolResult",
      call_id: "cut",
      output: 'Not proposed: `text` is only "due".',
      refused: true,
    },
    {
      kind: "ToolCall",
      call_id: "stopped",
      name: "propose_edit",
      arguments: '{"action":"replace","anchor":"a","text":"b"}',
    },
    {
      kind: "ToolResult",
      call_id: "stopped",
      output: STOPPED_TOOL_RESULT,
      refused: false,
    },
    {
      kind: "ToolCall",
      call_id: "read",
      name: "read_document",
      arguments: "{}",
    },
    { kind: "ToolResult", call_id: "read", output: "# Title" },
  ];

  it("names only propose_edit calls whose result refused them", () => {
    expect([...refusedProposalIds(turns)]).toEqual(["cut"]);
  });

  it("never stamps a status onto a refusal", () => {
    const out = annotateProposalStatuses(turns, { cut: "rejected" });
    expect(out[3]).toBe(turns[3]);
  });

  // The backend's word, not the result's: words that read as a proposal
  // don't make one.
  it("reads a refusal from the result's outcome, not its words", () => {
    const result = (output: string, refused?: boolean) => ({
      kind: "ToolResult" as const,
      call_id: "c",
      output,
      refused,
    });
    expect(isRefusal(result("Edit proposed - or not.", true))).toBe(true);
    expect(isRefusal(result("Fine.", false))).toBe(false);
    // A tool that answered without saying: nothing to show.
    expect(isRefusal(result("Unknown tool: propose_edit"))).toBe(true);
  });

  it("gives a history saved before outcomes its proposals' outcomes once", () => {
    const legacy = turns.map((t) =>
      t.kind === "ToolResult" ? { ...t, refused: undefined } : t,
    );
    const read = withOutcomes(legacy);
    expect([...refusedProposalIds(read)]).toEqual(["cut"]);
    // Not a proposal: left as it was.
    expect(read[7]).toBe(legacy[7]);
    // Already said: untouched.
    expect(withOutcomes(turns)).toEqual(turns);
  });
});

const history: AgentTurn[] = [
  { kind: "User", text: "tighten the intro" },
  {
    kind: "ToolCall",
    call_id: "call-1",
    name: "propose_edit",
    arguments: '{"action":"replace","anchor":"a","text":"b"}',
  },
  {
    kind: "ToolResult",
    call_id: "call-1",
    output: "Edit proposed.",
    refused: false,
  },
  { kind: "Assistant", text: "Tightened the intro." },
];

describe("annotateProposalStatuses", () => {
  it("appends the current status to a known proposal's tool result", () => {
    const out = annotateProposalStatuses(history, { "call-1": "pending" });
    const result = out[2];
    if (result.kind !== "ToolResult") throw new Error("turn order changed");
    expect(result.output).toContain("Edit proposed.");
    expect(result.output).toContain("NOT yet accepted or rejected");
  });

  it("distinguishes accepted from rejected", () => {
    const accepted = annotateProposalStatuses(history, {
      "call-1": "accepted",
    });
    const rejected = annotateProposalStatuses(history, {
      "call-1": "rejected",
    });
    expect((accepted[2] as { output: string }).output).toContain("accepted");
    expect((rejected[2] as { output: string }).output).toContain("rejected");
  });

  it("leaves tool results absent from the status map untouched", () => {
    const out = annotateProposalStatuses(history, { "other-call": "pending" });
    expect(out[2]).toBe(history[2]);
  });

  it("returns the history unchanged when there are no statuses", () => {
    expect(annotateProposalStatuses(history, {})).toBe(history);
  });

  it("never rewrites the stored turns themselves", () => {
    const before = (history[2] as { output: string }).output;
    annotateProposalStatuses(history, { "call-1": "invalid" });
    expect((history[2] as { output: string }).output).toBe(before);
  });
});
