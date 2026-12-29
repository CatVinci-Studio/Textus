// While an export copies a page, nothing on it is let go: a view emptied far
// from the screen as the export waited for pictures was copied blank (#989).

const holds = new WeakMap<Element, number>();

/** Holds all that is drawn in `scroller` until the returned release, called
 *  once; two exports at a time each hold it. */
export function holdDrawn(scroller: Element, released: () => void): () => void {
  holds.set(scroller, (holds.get(scroller) ?? 0) + 1);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const left = holds.get(scroller)! - 1;
    if (left) holds.set(scroller, left);
    else {
      holds.delete(scroller);
      released();
    }
  };
}

export const drawnIsHeld = (scroller: Element): boolean => holds.has(scroller);
