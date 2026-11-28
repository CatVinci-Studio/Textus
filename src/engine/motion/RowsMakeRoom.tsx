import { useEffect, useRef } from "react";
import { FlipOnChange, drawn, measure, play } from "./flip";

/** The rows matching `selector` in `root` that are on screen, top first:
 *  a long tree measures only what can be seen. */
function rowsInSight(root: Element | null, selector: string): Element[] {
  if (!root) return [];
  const bottom = window.innerHeight;
  const rows: Element[] = [];
  for (const row of root.querySelectorAll(
    `:is(${selector}):not(.motion-ghost)`,
  )) {
    const box = row.getBoundingClientRect();
    if (box.top > bottom) break;
    // Hidden rows (a closed <details>) count too: they are what arrives.
    if (box.bottom >= 0 || box.height === 0) rows.push(row);
  }
  return rows;
}

/**
 * A list whose rows fold away or open under one (a folder, an outline's
 * heading, a group of pages): when `watch` changes, the rows on screen glide
 * to their new places and the rows it opened come in just under where they
 * show; folded, the rows that go fade out where they stood as the rest
 * glide up over them. Shown at once, the rows below jumped by the opened
 * rows' height.
 * A `watch` of null is a list not filled yet: its first rows just appear.
 */
export function RowsMakeRoom({
  watch,
  root,
  rows,
  quiet = false,
}: {
  watch: unknown;
  root: () => Element | null;
  /** What a row is, inside `root`. */
  rows: string;
  /** More than a screenful moves: shown at once, as a glide that long only
   *  costs frames. */
  quiet?: boolean;
}) {
  const last = useRef(watch);
  const still = useRef(quiet);
  useEffect(() => {
    last.current = watch;
    still.current = quiet;
  });
  return (
    <FlipOnChange
      watch={watch}
      still={() => last.current === null || still.current}
      targets={() => rowsInSight(root(), rows)}
      duration="--dur-base"
      easing="--ease-out"
      enters
      departIn={root}
    />
  );
}

/** The same for a change made by hand (a <details> opened): `change` runs at
 *  once, and the rows make room around what it opened or folded. */
export function makeRoomFor(
  root: Element | null,
  rows: string,
  change: () => void,
): void {
  const before = measure(rowsInSight(root, rows));
  for (const el of [...before.keys()]) if (!drawn(el)) before.delete(el);
  change();
  play(before, {
    duration: "--dur-base",
    easing: "--ease-out",
    arrived: () => rowsInSight(root, rows),
    departIn: root,
  });
}
