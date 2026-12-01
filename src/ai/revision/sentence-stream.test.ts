import { describe, expect, it } from "vitest";
import {
  composeOps,
  keptOps,
  layoutOps,
  opsText,
  type StreamLayout,
  type StreamOp,
} from "./sentence-stream";

const UNITS = [
  "The keeper woke before dawn. ",
  "He climbed the stairs slowly. ",
  "The lamp was still warm. ",
  "The sea was calm.",
];

/** The ops as the backend sends them, every `step` characters of their
 *  texts: each op's id comes before its text. */
function arriving(ops: StreamOp[], step = 3): StreamOp[][] {
  const out: StreamOp[][] = [];
  ops.forEach((op, i) => {
    const before = ops.slice(0, i);
    for (let n = 0; n <= op.text.length; n += step)
      out.push([...before, { ...op, text: op.text.slice(0, n), done: false }]);
    out.push(ops.slice(0, i + 1));
  });
  return out;
}

const OPS: StreamOp[] = [
  { from: 1, to: 2, text: "He climbed the stairs with care. ", done: true },
  { from: 3, to: 3, text: "Gulls slept on the rail. ", done: true },
  { from: 3, to: 4, text: "The sea lay calm.", done: true },
];

/** Every layout the reveal shows, the stream arriving and shown as it
 *  comes. */
function layouts(units: string[], ops: StreamOp[]): StreamLayout[] {
  return arriving(ops).map((now) =>
    layoutOps(units, now, opsText(now).length, false),
  );
}

describe("layoutOps", () => {
  it("writes each sentence in its original's place from its first character", () => {
    const l = layoutOps(
      UNITS,
      [{ from: 1, to: 2, text: "H", done: false }],
      1,
      false,
    );
    expect(l.partial).toEqual({ text: "H", rewrites: 1, at: 1 });
    expect(l.pieces).toEqual([]);
    expect(l.reached).toBe(1);
  });

  it("never moves back: what was reached stays reached, a struck original stays struck", () => {
    let reached = 0;
    let struck = 0;
    for (const l of layouts(UNITS, OPS)) {
      expect(l.reached).toBeGreaterThanOrEqual(reached);
      reached = l.reached;
      expect(l.pieces.length).toBeGreaterThanOrEqual(struck);
      struck = l.pieces.length;
      // The sentence being written stands where its op said, always.
      if (l.partial)
        expect(OPS.some((op) => op.from === l.partial!.at)).toBe(true);
    }
  });

  it("strikes only the original being rewritten; an insertion strikes none", () => {
    const insert = layoutOps(
      UNITS,
      [OPS[0], { from: 3, to: 3, text: "Gulls", done: false }],
      OPS[0].text.length + 5,
      false,
    );
    expect(insert.partial).toEqual({ text: "Gulls", rewrites: null, at: 3 });
    expect(insert.pieces.map((p) => [p.start, p.end])).toEqual([[1, 2]]);
  });

  it("follows the reveal, not the stream: text not shown yet isn't laid out", () => {
    const l = layoutOps(UNITS, OPS, 10, false);
    expect(l.pieces).toEqual([]);
    expect(l.partial?.text).toBe("He climbed");
  });

  it("ends as the backend composes the edit", () => {
    const end = layoutOps(UNITS, OPS, opsText(OPS).length, true);
    expect(end.reached).toBe(UNITS.length);
    expect(end.pieces.map((p) => p.before)).toEqual([
      "He climbed the stairs slowly. ",
      "",
      "The sea was calm.",
    ]);
    expect(composeOps(UNITS, OPS)).toBe(
      "The keeper woke before dawn. He climbed the stairs with care. The lamp was still warm. Gulls slept on the rail. The sea lay calm.",
    );
  });

  it("takes a sentence out at once: its op has no text to wait for", () => {
    const l = layoutOps(
      UNITS,
      [{ from: 2, to: 3, text: "", done: true }],
      0,
      false,
    );
    expect(l.pieces).toEqual([
      { kind: "change", start: 2, end: 3, before: UNITS[2], after: "" },
    ]);
  });

  it("works the same in CJK text", () => {
    const units = [
      "灯塔看守人天亮前醒来。",
      "他慢慢爬上楼梯。",
      "灯还是温的。",
    ];
    const ops = [{ from: 1, to: 2, text: "他缓缓登梯。", done: true }];
    for (const l of layouts(units, ops))
      if (l.partial) expect(l.partial.rewrites).toBe(1);
    expect(composeOps(units, ops)).toBe(
      "灯塔看守人天亮前醒来。他缓缓登梯。灯还是温的。",
    );
  });
});

describe("keptOps", () => {
  it("keeps the completed changes and the originals of the rest", () => {
    const cut = [OPS[0], { ...OPS[1], text: "Gulls sl", done: false }];
    expect(keptOps(UNITS, cut)).toBe(
      "The keeper woke before dawn. He climbed the stairs with care. The lamp was still warm. The sea was calm.",
    );
    expect(keptOps(UNITS, [{ ...OPS[0], done: false }])).toBeNull();
  });
});
