import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import type { DirEntryInfo } from "../platform/bindings/files";
import { DRAW_ALL_ROWS } from "../engine/controls/useTreeKeys";

/** How many of a folder's rows are drawn around what is in sight, and
 *  added at a time as the keyboard nears an edge: about two screens. A row
 *  costs about half a millisecond to mount (a quarter of a second for 200
 *  on a slow machine), so a big folder mounts what can be seen, not all. */
export const ROWS_AT_ONCE = 60;
/** Focus this close to the edge of the drawn rows draws the next ones. */
const NEAR_END = 5;

/** Rows `from` to `to` (not included). */
type Range = readonly [number, number];

/** The indices of `ranges` and `single`, as runs of drawn rows. */
function runsOf(
  ranges: readonly Range[],
  single: readonly number[],
  count: number,
): Range[] {
  const drawn = new Uint8Array(count);
  for (const [from, to] of ranges)
    drawn.fill(1, Math.max(0, from), Math.min(count, to));
  for (const i of single) if (i >= 0 && i < count) drawn[i] = 1;
  const runs: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    if (!drawn[i]) continue;
    const last = runs.at(-1);
    if (last && last[1] === i) last[1] = i + 1;
    else runs.push([i, i + 1]);
  }
  return runs;
}

/** The element the tree scrolls in. */
const scrollerOf = (el: Element) =>
  el.closest<HTMLElement>(".sidebar-body") ??
  (document.scrollingElement as HTMLElement | null);

/**
 * A folder's rows, only those in or near sight mounted however many the
 * folder holds: the rest are blank space of their height, which a drop
 * lands in this folder on. Always drawn as well: the rows `needed`, and the
 * row with the keyboard (a name being typed in it). The keyboard nearing an
 * edge draws the next rows, and a range or End draws the rows held back
 * (DRAW_ALL_ROWS).
 */
export function TreeRowsInSight({
  dir,
  entries,
  needed,
  row,
}: {
  /** The folder's path: a drop on the blank rows lands in it. */
  dir: string;
  entries: DirEntryInfo[];
  /** Drawn wherever it is: the open document's row, the way to it, an
   *  open folder (whose rows give it its height). */
  needed: (entry: DirEntryInfo) => boolean;
  row: (entry: DirEntryInfo) => ReactNode;
}) {
  const [view, setView] = useState<Range>([0, ROWS_AT_ONCE]);
  const shown = useRef(view);
  shown.current = view;
  /** Drawn beyond the view by the keyboard or a range, until it moves. */
  const [held, setHeld] = useState<readonly Range[]>([]);
  const [focused, setFocused] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const rowHeight = useRef(0);
  const count = entries.length;
  const pinned: number[] = [];
  entries.forEach((entry, i) => {
    if (needed(entry) || entry.path === focused) pinned.push(i);
  });
  const runs = runsOf([view, ...held], pinned, count);

  // Where the folder's entries are against the scroller: the view follows.
  useLayoutEffect(() => {
    const start = top.current;
    const scroller = start && scrollerOf(start);
    if (!start || !scroller || count <= ROWS_AT_ONCE) return;
    let frame = 0;
    const follow = () => {
      frame = 0;
      const height = rowHeight.current || measuredRow(start);
      rowHeight.current = height;
      if (!height) return;
      const box = scroller.getBoundingClientRect();
      const viewTop = scroller === document.scrollingElement ? 0 : box.top;
      const viewBottom = viewTop + scroller.clientHeight;
      let y = start.getBoundingClientRect().top;
      let first = count;
      let last = 0;
      for (let i = 0; i < count; i++) {
        const tall = openFolderHeight(start, entries[i]!) ?? height;
        if (y + tall >= viewTop && first === count) first = i;
        if (y <= viewBottom) last = i;
        else break;
        y += tall;
      }
      if (first === count) first = Math.max(0, last);
      // Moved only once what is in sight nears the drawn rows' edge.
      const was = shown.current;
      const margin = ROWS_AT_ONCE / 4;
      if (
        was[0] <= Math.max(0, first - margin) &&
        was[1] >= Math.min(count, last + 1 + margin)
      )
        return;
      const around = ROWS_AT_ONCE / 2;
      setHeld([]);
      setView([Math.max(0, first - around), Math.min(count, last + around)]);
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(follow);
    };
    follow();
    scroller.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
    };
  }, [count, entries]);

  // The keyboard: kept drawn, and nearing an edge draws past it.
  useEffect(() => {
    const parent = top.current?.parentElement;
    if (!parent) return;
    const onFocus = (e: FocusEvent) => {
      const item = (e.target as HTMLElement).closest<HTMLElement>(
        "[data-path]",
      );
      const at = item
        ? entries.findIndex((x) => x.path === item.dataset.path)
        : -1;
      if (at < 0) return;
      setFocused(entries[at]!.path);
      const run = runs.find(([from, to]) => at >= from && at < to);
      if (!run) return;
      if (run[1] < count && at >= run[1] - NEAR_END)
        setHeld((h) => [...h, [run[1], run[1] + ROWS_AT_ONCE]]);
      if (run[0] > 0 && at < run[0] + NEAR_END)
        setHeld((h) => [...h, [run[0] - ROWS_AT_ONCE, run[0]]]);
    };
    // A gap's marker told to draw (a range, Select All, End): all of it.
    const onDrawAll = (e: Event) => {
      const marker = e.target as HTMLElement;
      if (marker.dataset.moreOf !== dir) return;
      const from = Number(marker.dataset.from);
      const to = Number(marker.dataset.to);
      flushSync(() => setHeld((h) => [...h, [from, to]]));
    };
    parent.addEventListener("focusin", onFocus);
    parent.addEventListener(DRAW_ALL_ROWS, onDrawAll, true);
    return () => {
      parent.removeEventListener("focusin", onFocus);
      parent.removeEventListener(DRAW_ALL_ROWS, onDrawAll, true);
    };
  });

  const gap = (from: number, to: number) => (
    <div
      key={`gap ${from}`}
      className="tree-rows-more"
      aria-hidden="true"
      data-drop-dir={dir}
      data-more-rows=""
      data-more-of={dir}
      data-from={from}
      data-to={to}
      style={
        {
          "--rows": to - from,
          ...(rowHeight.current ? { "--row": `${rowHeight.current}px` } : {}),
        } as CSSProperties
      }
    />
  );
  const out: ReactNode[] = [];
  let at = 0;
  for (const [from, to] of runs) {
    if (from > at) out.push(gap(at, from));
    for (let i = from; i < to; i++) out.push(row(entries[i]!));
    at = to;
  }
  if (at < count) out.push(gap(at, count));
  return (
    <>
      <div ref={top} className="tree-rows-top" aria-hidden="true" />
      {out}
    </>
  );
}

/** A drawn row's height, which text size changes. */
function measuredRow(start: HTMLElement): number {
  let el = start.nextElementSibling;
  while (
    el &&
    !el.classList.contains("tree-row") &&
    !el.querySelector(".tree-row")
  )
    el = el.nextElementSibling;
  const row = el?.classList.contains("tree-row")
    ? el
    : el?.querySelector(".tree-row");
  return row?.getBoundingClientRect().height ?? 0;
}

/** The folder of `path` drawn open below `start`'s folder. */
function openFolderEl(start: Element | null, path: string): HTMLElement | null {
  const parent = start?.parentElement;
  if (!parent) return null;
  for (const el of parent.children)
    if (
      el instanceof HTMLElement &&
      el.classList.contains("dir-node") &&
      el.dataset.dropDir === path
    )
      return el.querySelector(":scope > .dir-children") ? el : null;
  return null;
}

/** An open folder's height, with all its rows; null for any other entry. */
function openFolderHeight(
  start: HTMLElement,
  entry: DirEntryInfo,
): number | null {
  if (!entry.is_dir) return null;
  return (
    openFolderEl(start, entry.path)?.getBoundingClientRect().height ?? null
  );
}
