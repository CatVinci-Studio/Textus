// @vitest-environment jsdom

import { expect, it, vi } from "vitest";

const played: { before: Map<Element, DOMRect>; options: unknown }[] = [];
vi.mock("../../engine/motion/flip", () => ({
  measure: (els: Iterable<Element>) =>
    new Map([...els].map((el) => [el, el.getBoundingClientRect()])),
  play: (before: Map<Element, DOMRect>, options: unknown) =>
    played.push({ before, options }),
}));
const { growComposer } = await import("./composer-grow");

function composer() {
  const bar = document.createElement("div");
  bar.className = "inline-chat-bar";
  const input = document.createElement("textarea");
  bar.appendChild(input);
  document.body.appendChild(bar);
  let lines = 3;
  Object.defineProperty(input, "offsetHeight", { get: () => lines * 20 + 2 });
  return { bar, input, setLines: (n: number) => (lines = n) };
}

it("a line more: the composer's bar glides from where its top was", () => {
  const { bar, input, setLines } = composer();
  growComposer(input, () => setLines(4));
  expect(played).toHaveLength(1);
  expect([...played[0]!.before.keys()]).toEqual([bar]);
  expect(played[0]!.options).toMatchObject({
    duration: "--dur-fast",
    onTranslate: true,
  });
});

it("nothing moves when the text still fits its lines", () => {
  const { input } = composer();
  played.length = 0;
  growComposer(input, () => {});
  expect(played).toHaveLength(0);
});
