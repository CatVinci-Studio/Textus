/**
 * "A million characters of mixed content": every kind of block the editor
 * draws, CJK and Latin mixed, from a fixed seed. The typing benchmark uses
 * it; `node bench/perf/mixed-doc.ts <dir> [chars]` writes it (with its
 * pictures) to disk for the real app. Not committed.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface MixedDoc {
  name: string;
  markdown: string;
  /** Files the document links to, by relative path. */
  images: Record<string, Uint8Array>;
}

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ZH = [
  "城市更新不只是拆旧建新",
  "很多居民已经在这里生活了几十年",
  "他们的记忆和街道连在一起",
  "我们花了两个月的时间做访谈",
  "大多数受访者并不反对改造",
  "真正担心的是临时安置和租金上涨",
  "数据来自市统计局公开的年鉴",
  "结果和我们最初的猜想并不一致",
  "每一条街都有自己的节奏",
  "新的地铁站改变了人流的方向",
];
const EN = (
  "the renewal of a city is not only about tearing down old buildings " +
  "residents have lived here for decades and their memories are tied to " +
  "these streets most people do not oppose the plan what worries them is " +
  "temporary housing and rising rent the morning market opens at six"
).split(" ");
const LANGS = ["ts", "python", "rust", "go", "bash", "json", "css", "sql"];
const MATH = [
  "\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}",
  "\\sum_{k=0}^{n} \\binom{n}{k} = 2^n",
  "\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}",
  "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}^{-1} = \\frac{1}{ad-bc}\\begin{pmatrix} d & -b \\\\ -c & a \\end{pmatrix}",
];

// A 4x4 PNG in four colours: small local files, each its own name.
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFklEQVR42mP8z8DwnwEJMDGgAeIEAKrBAgEB5w3qAAAAAElFTkSuQmCC",
  ),
  (c) => c.charCodeAt(0),
);

class W {
  r: () => number;
  constructor(r: () => number) {
    this.r = r;
  }
  pick<T>(a: readonly T[]): T {
    return a[Math.floor(this.r() * a.length)];
  }
  zh(n: number) {
    let s = "";
    while (s.length < n) s += this.pick(ZH) + "，";
    return s.slice(0, -1) + "。";
  }
  en(words: number) {
    const w = Array.from({ length: words }, () => this.pick(EN)).join(" ");
    return w[0].toUpperCase() + w.slice(1) + ".";
  }
  /** Mixed prose with inline marks, about `n` characters. */
  prose(n: number, k: number) {
    const parts: string[] = [];
    let len = 0;
    let i = 0;
    while (len < n) {
      let s = i % 2 ? this.en(8 + Math.floor(this.r() * 10)) : this.zh(20);
      switch ((k + i) % 9) {
        case 0:
          s = `**${s}**`;
          break;
        case 1:
          s = `*${s}*`;
          break;
        case 2:
          s = `${s} ==重点 highlight==`;
          break;
        case 3:
          s = `${s} [链接 link](https://example.com/${k}/${i})`;
          break;
        case 4:
          s = `${s} \`code_${k}()\``;
          break;
        case 5:
          s = `${s} $x_{${k}}^2 + y = ${i}$`;
          break;
        case 6:
          s = `${s} [[笔记 Note ${k % 50}]]`;
          break;
        case 7:
          s = `${s}[^n${k}-${i}]`;
          break;
      }
      parts.push(s);
      len += s.length;
      i++;
    }
    return parts.join(" ");
  }
}

/** The document at about `chars` characters, counted without whitespace; the counts of tables, code,
 *  maths and pictures scale with it (200/300/300/100 at a million). */
export function mixedMillion(chars = 1_000_000): MixedDoc {
  const w = new W(random(1_000_000));
  const per = chars / 1_000_000;
  const special: string[] = [];
  const counts: [string, number][] = [
    ["table", Math.max(4, Math.round(200 * per))],
    ["code", Math.max(4, Math.round(300 * per))],
    ["math", Math.max(4, Math.round(300 * per))],
    ["image", Math.max(2, Math.round(100 * per))],
    ["mermaid", Math.max(1, Math.round(6 * per))],
    ["bullets", Math.round(400 * per)],
    ["numbers", Math.round(200 * per)],
    ["tasks", Math.round(100 * per)],
    ["quote", Math.round(200 * per)],
  ];
  for (const [kind, n] of counts)
    for (let i = 0; i < n; i++) special.push(kind);
  for (let i = special.length - 1; i > 0; i--) {
    const j = Math.floor(w.r() * (i + 1));
    [special[i], special[j]] = [special[j], special[i]];
  }
  const images: Record<string, Uint8Array> = {};
  const notes: string[] = [];
  const out: string[] = [];
  let size = 0;
  let k = 0;
  let tables = 0;
  const push = (s: string) => {
    out.push(s);
    size += s.replace(/\s/g, "").length;
  };
  push(`# 混合内容的百万字文档 A Million Characters`);
  // The special blocks spread evenly through the text, prose between.
  const total = special.length;
  let long = false;
  while (size < chars * 0.99) {
    k++;
    if (k % 40 === 0) push(`## 第 ${k / 40} 章 Chapter ${k / 40}`);
    else if (k % 13 === 0) push(`### ${w.zh(8)} ${k}`);
    else if (k % 29 === 0) push(`#### Part ${k}`);
    // The long paragraph, once, a fifth of the way in.
    if (size > chars * 0.2 && !long) {
      long = true;
      push(`LONG:${w.prose(5000, k)}`);
      continue;
    }
    const placed = total - special.length;
    if (special.length && size >= ((placed + 1) * chars) / (total + 1)) {
      const kind = special.pop()!;
      push(block(kind));
    } else push(w.prose(proseLength(), k));
  }
  while (special.length) push(block(special.pop()!));
  function proseLength() {
    return w.r() < 0.2
      ? 40 + Math.floor(w.r() * 80)
      : 300 + Math.floor(w.r() * 600);
  }
  function block(kind: string): string {
    switch (kind) {
      case "table": {
        tables++;
        // Every tenth a big one; the first big one has 60 rows.
        const rows =
          tables === 5
            ? 60
            : tables % 10 === 0
              ? 30 + (tables % 7)
              : 3 + (tables % 8);
        const cols = 3 + (tables % 4);
        const head = Array.from({ length: cols }, (_, c) =>
          c ? `列 ${c} Col` : "序号",
        );
        const lines = [`| ${head.join(" | ")} |`, `|${" --- |".repeat(cols)}`];
        for (let r = 0; r < rows; r++)
          lines.push(
            `| ${r + 1} | ${Array.from({ length: cols - 1 }, (_, c) => (c % 2 ? w.en(3) : w.zh(6))).join(" | ")} |`,
          );
        return lines.join("\n");
      }
      case "code": {
        const lang = w.pick(LANGS);
        const n = 4 + Math.floor(w.r() * 20);
        const lines = Array.from(
          { length: n },
          (_, l) =>
            `  value_${l} = compute(${l}, "${w.pick(EN)}") // ${w.zh(6)}`,
        );
        return "```" + lang + "\n" + lines.join("\n") + "\n```";
      }
      case "math":
        return `$$\n${w.pick(MATH)} \\quad (${k})\n$$`;
      case "image": {
        const name = `images/pic-${Object.keys(images).length}.png`;
        images[name] = PNG;
        return `![图 ${k} picture](${name})`;
      }
      case "mermaid":
        return [
          "```mermaid",
          "flowchart LR",
          `  A${k}[开始 Start] --> B${k}{检查 Check}`,
          `  B${k} -->|yes| C${k}[完成 Done]`,
          `  B${k} -->|no| D${k}[重试 Retry]`,
          "```",
        ].join("\n");
      case "bullets":
        return [
          `- ${w.prose(60, k)}`,
          `- ${w.zh(20)}`,
          `  - ${w.en(10)}`,
          `    - ${w.prose(40, k + 1)}`,
          `- ${w.en(12)}`,
        ].join("\n");
      case "numbers":
        return [
          `1. ${w.zh(24)}`,
          `2. ${w.prose(60, k)}`,
          `   1. ${w.en(9)}`,
          `3. ${w.zh(16)}`,
        ].join("\n");
      case "tasks":
        return [
          `- [x] ${w.zh(12)}`,
          `- [ ] ${w.en(8)}`,
          `  - [ ] ${w.zh(10)}`,
          `- [ ] ${w.prose(40, k)}`,
        ].join("\n");
      default: {
        if (k % 3 === 0) notes.push(`[^n${k}-7]: ${w.zh(20)}`);
        return `> ${w.prose(200, k)}\n>\n> ${w.zh(30)}`;
      }
    }
  }
  // Every footnote the prose names gets a definition, at the end.
  const refs = new Set<string>();
  for (const line of out)
    for (const m of line.matchAll(/\[\^(n[\d-]+)\]/g)) refs.add(m[1]);
  for (const id of refs) push(`[^${id}]: ${w.zh(16)}`);
  const markdown =
    out.map((l) => (l.startsWith("LONG:") ? l.slice(5) : l)).join("\n\n") +
    "\n";
  return {
    name: `mixed-${Math.round(chars / 1000)}k`,
    markdown,
    images,
  };
}

/** Characters as a reader counts them: everything but whitespace. */
const countChars = (md: string) => md.replace(/\s/g, "").length;

if (
  typeof process !== "undefined" &&
  process.argv[1]?.endsWith("mixed-doc.ts")
) {
  const dir = process.argv[2];
  const chars = Number(process.argv[3]) || 1_000_000;
  if (!dir)
    throw new Error("usage: node bench/perf/mixed-doc.ts <dir> [chars]");
  const doc = mixedMillion(chars);
  mkdirSync(join(dir, "images"), { recursive: true });
  for (const [path, bytes] of Object.entries(doc.images))
    writeFileSync(join(dir, path), bytes);
  writeFileSync(join(dir, `${doc.name}.md`), doc.markdown);
  console.log(
    `${doc.name}.md: ${doc.markdown.length} chars, ${countChars(doc.markdown)} non-space`,
  );
}
