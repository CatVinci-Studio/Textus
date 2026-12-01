import { describe, expect, it } from "vitest";
import { ProposalStream, type ProposalStreamEffects } from "./proposal-stream";

type Call =
  | { effect: "place"; callId: string; action: string; text?: string }
  | {
      effect: "feed";
      callId: string;
      text: string;
      done: boolean;
      ops?: { from: number; to: number; text: string; done: boolean }[];
      hunks?: unknown[];
    }
  | {
      effect: "finalize";
      callId: string;
      action: string;
      text?: string;
      hunks?: unknown[];
    }
  | { effect: "discard"; callId: string };

function machine() {
  const calls: Call[] = [];
  const effects: ProposalStreamEffects = {
    place: (callId, p) =>
      calls.push({ effect: "place", callId, action: p.action, text: p.text }),
    feed: (callId, text, done, _final, sentences) =>
      calls.push({
        effect: "feed",
        callId,
        text,
        done,
        ...(sentences ? { ops: sentences.ops.map((op) => ({ ...op })) } : {}),
      }),
    finalize: (callId, p) =>
      calls.push({
        effect: "finalize",
        callId,
        action: p.action,
        text: p.text,
        ...(p.hunks ? { hunks: p.hunks } : {}),
      }),
    discard: (callId) => calls.push({ effect: "discard", callId }),
  };
  return { stream: new ProposalStream(effects), calls };
}

describe("ProposalStream", () => {
  it("places where the backend placed it, then feeds the growing text", () => {
    const { stream, calls } = machine();
    stream.toolStart("c1", "propose_edit");
    // Its own argument fragments place nothing: the backend reads them.
    stream.argsDelta("c1", '{"action":"replace","anchor":"old","text":"new');
    expect(calls).toEqual([]);
    stream.place({
      callId: "c1",
      action: "replace",
      block: "k3f9",
      anchor: "old",
    });
    expect(calls[0]).toMatchObject({ effect: "place", callId: "c1" });
    stream.text("c1", "new ", false);
    stream.text("c1", "words", false);
    expect(calls.at(-1)).toEqual({
      effect: "feed",
      callId: "c1",
      text: "new words",
      done: false,
    });
  });

  it("feeds an edit by sentences as its changes, each where its op says", () => {
    const { stream, calls } = machine();
    stream.toolStart("c1", "propose_edit");
    const units = ["One. ", "Two. ", "Three."];
    stream.place({
      callId: "c1",
      action: "replace",
      block: "k3f9",
      anchor: units.join(""),
      units,
    });
    stream.op("c1", { index: 0, from: 1, to: 2, delta: "", done: false });
    stream.op("c1", { index: 0, from: 1, to: 2, delta: "Deux.", done: true });
    // The backend composes what completed; the text is its, never the window's.
    const hunks = [
      { kind: "same" as const, text: "One. " },
      { kind: "change" as const, before: "Two. ", after: "Deux. " },
      { kind: "same" as const, text: "Three." },
    ];
    stream.hunks("c1", hunks);
    stream.op("c1", { index: 1, from: 3, to: 3, delta: "Four", done: false });
    expect(calls.at(-1)).toEqual({
      effect: "feed",
      callId: "c1",
      text: "One. Deux. Three.",
      done: false,
      ops: [
        { from: 1, to: 2, text: "Deux.", done: true },
        { from: 3, to: 3, text: "Four", done: false },
      ],
    });
    // Stopped now, it keeps the change that completed.
    stream.finish("stopped");
    expect(calls.at(-1)).toMatchObject({
      effect: "finalize",
      text: "One. Deux. Three.",
      hunks,
    });
  });

  it("takes a call said to start again as the same call", () => {
    const { stream, calls } = machine();
    stream.toolStart("g1", "generate_image");
    stream.argsDelta(
      "g1",
      '{"action":"replace","alt":"","anchor":"![](a.png)","aspect":"16:9","prompt":"x',
    );
    expect(calls[0]).toMatchObject({ effect: "place", callId: "g1" });
    // The backend announces the picture it runs.
    stream.toolStart("g1", "generate_image");
    stream.finalCall("g1", "{}");
    expect(calls[calls.length - 1]).toEqual({
      effect: "discard",
      callId: "g1",
    });
  });

  it("discards a completed call the backend refused, and only that", () => {
    const { stream, calls } = machine();
    stream.toolStart("c1", "propose_edit");
    stream.finalCall("c1", '{"action":"append","text":"x"}');
    stream.result("c1", true);
    expect(calls.at(-1)).toEqual({ effect: "discard", callId: "c1" });
    // A result for a call it never saw, or one accepted: nothing.
    const before = calls.length;
    stream.result("other", true);
    stream.toolStart("c2", "propose_edit");
    stream.finalCall("c2", '{"action":"append","text":"y"}');
    stream.result("c2", false);
    expect(calls.slice(before).some((c) => c.effect === "discard")).toBe(false);
  });

  it("ignores tools other than propose_edit", () => {
    const { stream, calls } = machine();
    stream.toolStart("c1", "search_document");
    stream.argsDelta("c1", '{"action":"replace","anchor":"a","text":"b"}');
    expect(calls).toEqual([]);
  });

  it("closes the reveal on the final call, even textless ones", () => {
    const { stream, calls } = machine();
    stream.toolStart("c1", "propose_edit");
    stream.argsDelta("c1", '{"action":"delete","anchor":"gone"');
    stream.finalCall("c1", '{"action":"delete","anchor":"gone"}');
    expect(calls[calls.length - 1]).toEqual({
      effect: "feed",
      callId: "c1",
      text: "",
      done: true,
    });
  });

  it("discards a placed draft whose final arguments don't validate", () => {
    const { stream, calls } = machine();
    stream.toolStart("c1", "propose_edit");
    stream.place({ callId: "c1", action: "replace", anchor: "a" });
    stream.finalCall("c1", '{"action":"replace"}'); // replace without anchor
    expect(calls[calls.length - 1]).toEqual({
      effect: "discard",
      callId: "c1",
    });
  });

  it("stop freezes a placed draft as a decidable proposal", () => {
    const { stream, calls } = machine();
    stream.toolStart("c1", "propose_edit");
    stream.place({ callId: "c1", action: "replace", anchor: "a" });
    stream.text("c1", "partial wor", false);
    stream.finish("stopped");
    expect(calls[calls.length - 2]).toEqual({
      effect: "feed",
      callId: "c1",
      text: "partial wor",
      done: true,
    });
    expect(calls[calls.length - 1]).toMatchObject({
      effect: "finalize",
      callId: "c1",
      action: "replace",
      text: "partial wor",
    });
  });

  it("failure discards a placed draft", () => {
    const { stream, calls } = machine();
    stream.toolStart("c1", "propose_edit");
    stream.place({ callId: "c1", action: "replace", anchor: "a" });
    stream.text("c1", "b", false);
    stream.finish("failed");
    expect(calls[calls.length - 1]).toEqual({
      effect: "discard",
      callId: "c1",
    });
  });

  it("ending never surfaces a draft that was never placed", () => {
    const { stream, calls } = machine();
    stream.toolStart("c1", "propose_edit");
    stream.argsDelta("c1", '{"action":"repl'); // action not even complete
    stream.finish("stopped");
    expect(calls).toEqual([]);
  });

  it("finish after a completed call is a no-op", () => {
    const { stream, calls } = machine();
    stream.toolStart("c1", "propose_edit");
    stream.argsDelta("c1", '{"action":"append","text":"done"}');
    stream.finalCall("c1", '{"action":"append","text":"done"}');
    const before = calls.length;
    stream.finish("stopped");
    expect(calls.length).toBe(before);
  });
});
