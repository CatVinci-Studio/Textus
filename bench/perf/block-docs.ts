/**
 * 50,000 characters each in one shape: paragraphs, or all of it in one
 * block - which can't be drawn only near the screen, so every key pays for
 * the whole of it (TYPING_DOCS=para-50k,lines-50k,table-50k,code-50k).
 */
const TEXT =
  "城市更新不只是拆旧建新，很多居民已经在这里生活了几十年，他们的记忆和街道连在一起。" +
  "我们花了两个月的时间做访谈，大多数受访者并不反对改造，真正担心的是临时安置和租金上涨。";
const SIZE = 50_000;

function lines(line: (i: number) => string): string[] {
  const out: string[] = [];
  for (let i = 0, size = 0; size < SIZE; i++) {
    out.push(line(i));
    size += out[i].length;
  }
  return out;
}

const cut = (i: number, size: number) =>
  (TEXT + TEXT).slice(i % 20, (i % 20) + size);

export const BLOCK_DOCS: Record<string, () => string> = {
  "para-50k": () => lines((i) => cut(i, 110)).join("\n\n"),
  // As pasted from a text file: no blank lines, so one paragraph.
  "lines-50k": () => lines((i) => cut(i, 110)).join("\n"),
  "table-50k": () =>
    "| 一 | 二 | 三 | 四 |\n|---|---|---|---|\n" +
    lines(
      (i) => `| ${[0, 1, 2, 3].map((k) => cut(i + k, 20)).join(" | ")} |`,
    ).join("\n"),
  "code-50k": () =>
    "```js\n" +
    lines(
      (i) => `const value${i} = compute(${i}, "${cut(i, 20)}"); // note`,
    ).join("\n") +
    "\n```",
};
