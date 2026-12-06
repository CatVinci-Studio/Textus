import { expect, it } from "vitest";
import { definitionsFor, definitionsFrom } from "./source-definitions";

const texts = [
  "[first]: /1",
  "[a]: /a",
  "[B Label]: /b",
  "[^n1-2]: a footnote",
  "[c]: /c",
  "[d]: /d",
  "no label at all",
];

it("reads a text with the definitions it refers to, the first and those without a label", () => {
  const definitions = definitionsFrom(texts);
  const read = (text: string) =>
    definitionsFor(text, definitions).split("\n\n");
  expect(read("see [a], [text][b   label] and a note[^n1-2]")).toEqual([
    "[first]: /1",
    "[a]: /a",
    "[B Label]: /b",
    "[^n1-2]: a footnote",
    "no label at all",
  ]);
  // Spaced inside its brackets, across a line, any case.
  expect(read("[ C ] and d without brackets")).toEqual([
    "[first]: /1",
    "[c]: /c",
    "no label at all",
  ]);
  expect(read("plain text")).toEqual(["[first]: /1", "no label at all"]);
});

it("looks each definition's labels up once, not once per text read", () => {
  const many = Array.from({ length: 2000 }, (_, i) => `[^n${i}]: note ${i}`);
  const definitions = definitionsFrom(many);
  let read = 0;
  for (const part of definitions.parts) {
    const labels = part.labels;
    Object.defineProperty(part, "labels", {
      get: () => {
        read++;
        return labels;
      },
    });
  }
  for (let i = 0; i < 200; i++)
    expect(definitionsFor(`text[^n${i}]`, definitions)).toBe(
      i === 0 ? many[0] : `${many[0]}\n\n${many[i]}`,
    );
  expect(read).toBeLessThan(2 * many.length);
});
