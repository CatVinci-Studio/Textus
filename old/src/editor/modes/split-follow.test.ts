import { expect, it } from "vitest";
import { followTop, type PaneAnchors } from "./split-follow";

const pane = (
  tops: (number | null)[],
  top: number,
  max: number,
): PaneAnchors => ({
  count: tops.length,
  at: (i) => tops[i] ?? null,
  top,
  max,
});

// Source: a paragraph, a 60-line table, a heading, more text. Preview: the
// same, the table five times as tall.
const SOURCE = [0, 40, 1000, 1040];
const PREVIEW = [0, 60, 5060, 5120];

it("puts the same block at the other side's top", () => {
  expect(followTop(pane(SOURCE, 1000, 3000), pane(PREVIEW, 0, 8000))).toBe(
    5060,
  );
  expect(followTop(pane(PREVIEW, 5060, 8000), pane(SOURCE, 0, 3000))).toBe(
    1000,
  );
});

it("goes as far into a block as the leading side is into it", () => {
  // Halfway through the table on either side.
  expect(followTop(pane(SOURCE, 520, 3000), pane(PREVIEW, 0, 8000))).toBe(2560);
  expect(followTop(pane(PREVIEW, 2560, 8000), pane(SOURCE, 0, 3000))).toBe(520);
});

it("brings the other side to its end at the end", () => {
  expect(followTop(pane(SOURCE, 3000, 3000), pane(PREVIEW, 0, 8000))).toBe(
    8000,
  );
  // A block within the last screen of the follower ties nothing: from the
  // last one that can come to the top, straight to both ends.
  expect(
    followTop(pane(SOURCE, 1020, 1030), pane(PREVIEW, 0, 5100)),
  ).toBeCloseTo(5060 + (20 / 30) * 40);
});

it("skips a block without a place and goes by proportion with none", () => {
  expect(
    followTop(pane([0, null, 1000], 1000, 3000), pane([0, 70, 5060], 0, 8000)),
  ).toBe(5060);
  expect(followTop(pane([], 150, 300), pane([], 0, 900))).toBe(450);
});
