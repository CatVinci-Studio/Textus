import { describe, expect, it } from "vitest";
import { anchorAt, indexAfter } from "./drop-slot";

/** `group` dropped at slot `at` of `row` as the drop does it: the last
 *  first, each put right after the anchor (moveTab: out, then in). */
function land(row: string[], at: number, group: string[]): string[] {
  const anchor = anchorAt(row, at, group);
  let now = [...row];
  for (const id of [...group].reverse()) {
    const index = indexAfter(now, id, anchor);
    now = now.filter((t) => t !== id);
    now.splice(index, 0, id);
  }
  return now;
}

// Each case: the row, the slot shown (among all its tabs), the tabs
// dropped in order (n* new, the rest already open), what the row becomes.
const cases: [string, string[], number, string[], string[]][] = [
  ["one new file mid-row", ["a", "b", "c"], 1, ["n1"], ["a", "n1", "b", "c"]],
  ["at the row's start", ["a", "b"], 0, ["n1"], ["n1", "a", "b"]],
  ["at the row's end", ["a", "b"], 2, ["n1"], ["a", "b", "n1"]],
  [
    "an open tab moved right",
    ["a", "b", "c", "d"],
    3,
    ["a"],
    ["b", "c", "a", "d"],
  ],
  [
    "an open tab moved left",
    ["a", "b", "c", "d"],
    1,
    ["c"],
    ["a", "c", "b", "d"],
  ],
  [
    "an open tab just before the slot stays",
    ["a", "b", "c"],
    2,
    ["b"],
    ["a", "b", "c"],
  ],
  [
    "an open tab just after the slot stays",
    ["a", "b", "c"],
    1,
    ["b"],
    ["a", "b", "c"],
  ],
  [
    "two open tabs, one each side",
    ["a", "b", "c", "d", "e"],
    3,
    ["a", "e"],
    ["b", "c", "a", "e", "d"],
  ],
  [
    "several new",
    ["a", "b"],
    1,
    ["n1", "n2", "n3"],
    ["a", "n1", "n2", "n3", "b"],
  ],
  [
    "new and open interleaved",
    ["a", "b", "c", "d"],
    2,
    ["n1", "d", "n2", "a"],
    ["b", "n1", "d", "n2", "a", "c"],
  ],
  [
    "an open tab from another row",
    ["a", "b"],
    1,
    ["x", "n1"],
    ["a", "x", "n1", "b"],
  ],
  ["every tab of the row dropped", ["a", "b"], 1, ["b", "a"], ["b", "a"]],
];

describe("tabs dropped together at a slot", () => {
  it.each(cases)("%s", (_name, row, at, group, expected) => {
    expect(land(row, at, group)).toEqual(expected);
  });
});

describe("indexAfter", () => {
  it("is at the end when the tab it follows has gone", () => {
    expect(indexAfter(["a", "b"], "n", "z")).toBe(2);
  });
});
