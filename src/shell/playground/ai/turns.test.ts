import { describe, expect, it } from "vitest";
import { parseProposal } from "../../../panels/ai/chat/proposal";
import { parseComment } from "../../../panels/ai/chat/comment-args";
import { answerTurns, blocksFor, replyTurns } from "./turns";

const blocks = [
  { id: "h1", markdown: "# Title", kind: "heading" },
  { id: "p1", markdown: "First paragraph, wordy.", kind: "paragraph" },
  { id: "p2", markdown: "Second one.", kind: "paragraph" },
  { id: "e1", markdown: "", kind: "paragraph" },
];

describe("blocksFor", () => {
  it("takes every block with text when nothing is selected", () => {
    expect(blocksFor(null, blocks).map((b) => b.id)).toEqual([
      "h1",
      "p1",
      "p2",
    ]);
  });

  it("takes the blocks the selection touches", () => {
    expect(blocksFor("wordy", blocks).map((b) => b.id)).toEqual(["p1"]);
    expect(
      blocksFor("First paragraph, wordy.\n\nSecond one.", blocks).map(
        (b) => b.id,
      ),
    ).toEqual(["p1", "p2"]);
  });

  it("falls back to the whole document for a selection it can't place", () => {
    expect(blocksFor("**First** paragraph", blocks)).toHaveLength(3);
  });

  it("sends only ids and text", () => {
    expect(blocksFor("Second", blocks)).toEqual([
      { id: "p2", markdown: "Second one." },
    ]);
  });
});

describe("answerTurns", () => {
  const turns = answerTurns(
    "polish it",
    {
      reply: "Tightened two paragraphs.",
      edits: [
        {
          action: "replace",
          block: "p1",
          last_block: "p2",
          text: "First paragraph.\n\nSecond.",
          reason: "Cut the filler",
        },
        { action: "delete", block: "h1" },
        { action: "replace", block: "nope", text: "x" },
      ],
      comments: [
        {
          block: "p1",
          anchor: "wordy",
          comment: "Say it plainly.",
          suggestion: "plain",
        },
        { block: "p2", anchor: "not there", comment: "Whole block." },
      ],
    },
    blocks,
  );

  it("starts with the message and ends with the reply", () => {
    expect(turns[0]).toEqual({ kind: "User", text: "polish it", images: [] });
    expect(turns[turns.length - 1]).toEqual({
      kind: "Assistant",
      text: "Tightened two paragraphs.",
    });
  });

  it("makes each edit a settled propose_edit the panel reads as a proposal", () => {
    const calls = turns.filter(
      (t) => t.kind === "ToolCall" && t.name === "propose_edit",
    );
    expect(calls).toHaveLength(2);
    const [run, gone] = calls.map((c) =>
      c.kind === "ToolCall" ? parseProposal(c.arguments) : null,
    );
    expect(run).toMatchObject({
      action: "replace",
      block: "p1",
      lastBlock: "p2",
      anchor: "First paragraph, wordy.\n\nSecond one.",
      text: "First paragraph.\n\nSecond.",
      reason: "Cut the filler",
    });
    expect(gone).toMatchObject({
      action: "delete",
      block: "h1",
      anchor: "# Title",
    });
  });

  it("answers each call with its result", () => {
    const ids = turns.flatMap((t) =>
      t.kind === "ToolCall" || t.kind === "ToolResult"
        ? [[t.kind, t.call_id]]
        : [],
    );
    expect(ids.slice(0, 2)).toEqual([
      ["ToolCall", "playground-edit#0"],
      ["ToolResult", "playground-edit#0"],
    ]);
  });

  it("makes each comment an add_comment on words its block holds", () => {
    const comments = turns.flatMap((t) =>
      t.kind === "ToolCall" && t.name === "add_comment"
        ? [parseComment(t.arguments)]
        : [],
    );
    expect(comments).toEqual([
      {
        block: "p1",
        anchor: "wordy",
        comment: "Say it plainly.",
        suggestion: "plain",
      },
      { block: "p2", anchor: "Second one.", comment: "Whole block." },
    ]);
  });
});

describe("replyTurns", () => {
  it("is the message and the reply", () => {
    expect(replyTurns("hi", "hello")).toEqual([
      { kind: "User", text: "hi", images: [] },
      { kind: "Assistant", text: "hello" },
    ]);
  });
});
