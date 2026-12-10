import { expect, it } from "vitest";
import { clamp } from "./clamp";

it("holds a value inside its range, and at the low end when the range is empty", () => {
  expect(clamp(5, 0, 10)).toBe(5);
  expect(clamp(-3, 0, 10)).toBe(0);
  expect(clamp(12, 0, 10)).toBe(10);
  // A box bigger than its room keeps its start in view.
  expect(clamp(5, 8, 4)).toBe(8);
});
