// The split view's two sides kept at the same place in the document
// (src/editor/modes/split-follow.ts), shared by the Chromium flow
// (split-follow.spec.ts) and the real-WebKit scenario
// (webkit/split-follow.run.ts). Pass the page functions to
// `page.evaluate` / `host.evaluate`: each stands alone.

const paragraph = (n: number) =>
  `Paragraph ${n}: the quick brown fox jumps over the lazy dog, and keeps going a while so the line wraps in a narrow pane.`;

/** A picture far taller than its one line of source. */
const TALL = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="1400"><rect width="400" height="1400" fill="#89a"/></svg>',
).toString("base64")}`;

/** Paragraphs, a 60-row table, a tall picture and display maths: each
 *  a different height on either side. */
export const SPLIT_DOC = [
  "# Split follow",
  ...Array.from({ length: 12 }, (_, i) => paragraph(i)),
  "## Before table",
  "| Row | Value |\n| --- | --- |\n" +
    Array.from(
      { length: 60 },
      (_, i) => `| Row ${i + 1} | cell ${i + 1}<br>second line |`,
    ).join("\n"),
  "## After table",
  ...Array.from({ length: 4 }, (_, i) => paragraph(100 + i)),
  `![tall](${TALL})`,
  "## After picture",
  "$$\n\\begin{aligned}\na &= b + c \\\\\nd &= \\frac{e}{f} \\\\\ng &= \\sum_{i=1}^{n} h_i \\\\\nj &= \\int_0^1 k\\,dx\n\\end{aligned}\n$$",
  "## After maths",
  ...Array.from({ length: 40 }, (_, i) => paragraph(200 + i)),
].join("\n\n");

type Side = "source" | "preview";

/** What a place is on either side: a heading's or a table row's text. */
export interface Place {
  side: Side;
  /** The source line's start, or the preview element's text. */
  text: string;
}

/**
 * Scrolls `place.side` until the place's top is at the side's top, as the
 * reader would bring it there (the side marked as the one in use first),
 * then reports where the same place is on the other side: its distance
 * from that side's top, and the height of one of its lines.
 */
export async function bringToTop(place: Place): Promise<{
  led: number;
  offset: number | null;
  line: number;
}> {
  const tab = '[data-active-tab="true"]';
  const panes = {
    source: document.querySelector<HTMLElement>(
      `${tab} .split-source .cm-scroller`,
    )!,
    preview: document.querySelector<HTMLElement>(`${tab} .split-preview`)!,
  };
  const frames = (n: number) =>
    new Promise<void>((resolve) => {
      const step = (left: number) =>
        left ? requestAnimationFrame(() => step(left - 1)) : resolve();
      step(n);
    });
  const words = (text: string) =>
    text
      .replace(/^#+ /, "")
      .replace(/^\|\s*|\s*\|$/g, "")
      .trim();
  /** The element showing `text` on `side`, if drawn. */
  const find = (side: Side, text: string): HTMLElement | null => {
    if (side === "source") {
      for (const line of panes.source.querySelectorAll<HTMLElement>(".cm-line"))
        if (line.textContent?.startsWith(text)) return line;
      return null;
    }
    const want = words(text);
    for (const el of panes.preview.querySelectorAll<HTMLElement>(
      "h1, h2, h3, tr",
    )) {
      const first =
        el.tagName === "TR"
          ? el.querySelector("td, th")?.textContent
          : el.textContent;
      if (first?.trim() === want) return el;
    }
    return null;
  };
  const other: Side = place.side === "source" ? "preview" : "source";
  const pane = panes[place.side];
  // The reader's input in this side: it leads.
  pane.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 0 }));
  pane.scrollTop = 0;
  await frames(3);
  let found = find(place.side, place.text);
  while (!found && pane.scrollTop < pane.scrollHeight - pane.clientHeight) {
    pane.scrollTop += pane.clientHeight * 0.7;
    await frames(3);
    found = find(place.side, place.text);
  }
  if (!found) throw new Error(`no ${place.text} in the ${place.side}`);
  // Twice: the first brings it near, laid out; the second exact.
  for (let i = 0; i < 2; i++) {
    const el = find(place.side, place.text) ?? found;
    pane.scrollTop +=
      el.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    await frames(4);
  }
  const led = find(place.side, place.text)!;
  const there = find(other, place.text);
  const otherTop = panes[other].getBoundingClientRect().top;
  const sourceLine = place.side === "source" ? led : there;
  return {
    led: Math.round(
      led.getBoundingClientRect().top - pane.getBoundingClientRect().top,
    ),
    offset: there
      ? Math.round(there.getBoundingClientRect().top - otherTop)
      : null,
    line: Math.round(sourceLine?.getBoundingClientRect().height ?? 0),
  };
}

/** The places checked: the heading after the table either way, and a row
 *  midway through the table either way. */
export const PLACES: Place[] = [
  { side: "source", text: "## After table" },
  { side: "preview", text: "## After table" },
  { side: "source", text: "## After maths" },
  { side: "preview", text: "## After maths" },
  { side: "source", text: "| Row 30 |" },
  { side: "preview", text: "| Row 30 |" },
];
