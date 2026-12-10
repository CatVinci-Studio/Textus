/// How far a scroller goes to put a box at a line of it (ScrollOwner.goTo).

/** Where `goTo` puts what it goes to. */
export type Align =
  "nearest" | "third" | "center" | "top" | "bottom" | { y: number };

/** How far to scroll to put `at` at `align` in a scroller whose top is
 *  `top` and that shows `height` px. */
function deltaFor(
  at: { top: number; bottom: number },
  align: Align,
  top: number,
  height: number,
  margin: number,
  foot: number,
): number {
  if (typeof align === "object") return at.top - top - align.y;
  switch (align) {
    case "nearest":
      // Gone past an edge, it lands `margin` (`foot`) clear of it.
      if (at.top < top) return at.top - (top + margin);
      if (at.bottom > top + height - foot)
        return at.bottom - (top + height - foot);
      return 0;
    case "third":
      return at.top - (top + height / 3);
    case "center":
      return (at.top + at.bottom) / 2 - (top + height / 2);
    case "top":
      return at.top - (top + margin);
    case "bottom":
      return at.bottom - (top + height - margin);
  }
}

/** A box on screen, as goTo is given it. */
export type Box = { top: number; bottom: number };

/** A box measured once, as the page scrolls on: its place in the content
 *  is taken now, and read back on screen as the scroller moves (a glide's
 *  own writes move it, and its target with them). */
function fixed(scroller: HTMLElement, at: Box): () => Box {
  const top0 = scroller.getBoundingClientRect().top;
  const into = at.top - top0 + scroller.scrollTop;
  const height = at.bottom - at.top;
  return () => {
    const top =
      into - scroller.scrollTop + scroller.getBoundingClientRect().top;
    return { top, bottom: top + height };
  };
}

/** The scroll position that puts `at` at `align` in `scroller`, as a
 *  function read again each frame of a glide (what is drawn on the way
 *  moves it); null where nothing is to move. */
export function alignedTarget(
  scroller: HTMLElement,
  at: Box | (() => Box | null),
  align: Align,
  opts: { margin?: number; foot?: number; ifHidden?: boolean },
): (() => number) | null {
  const { margin = 0, foot = 0 } = opts;
  const read = typeof at === "function" ? at : fixed(scroller, at);
  const first = read();
  if (!first) return null;
  const box = scroller.getBoundingClientRect();
  const height = scroller.clientHeight;
  const hidden = first.top < box.top || first.bottom > box.top + height;
  if (opts.ifHidden && !hidden) return null;
  if (deltaFor(first, align, box.top, height, margin, foot) === 0) return null;
  // "nearest" is the edge it went past, decided once: mid-glide it is in
  // sight, and nearest would say stay.
  const [line, room]: [Align, number] =
    align !== "nearest"
      ? [align, margin]
      : first.top < box.top
        ? ["top", margin]
        : ["bottom", foot];
  // The same however far the page has scrolled meanwhile.
  let last = first;
  return () => {
    last = read() ?? last;
    const top = scroller.getBoundingClientRect().top;
    return (
      scroller.scrollTop +
      deltaFor(last, line, top, scroller.clientHeight, room, room)
    );
  };
}
