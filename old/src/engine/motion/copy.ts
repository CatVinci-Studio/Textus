/**
 * The one way motion copies an element (a row folding away, a list item
 * removed, a block cross-fading, an island lifted, a dragged item): a deep
 * clone that is nobody's - no id and none of `strip`'s attributes on it or
 * inside it, hidden from assistive technology, inert, not hit by the
 * pointer, and marked a ghost, so no entrance of its own replays and
 * nothing counts it as one of its list's rows.
 */

/** Marks a copy: its entrances don't replay, lists skip it. */
export const GHOST = "motion-ghost";

export interface CopyOptions {
  /** Attributes it and everything inside it lose, besides `id`. */
  strip?: readonly string[];
  /** Classes it and everything inside it lose (a lifted look). */
  classes?: readonly string[];
  /** Inline styles it and everything inside it lose (a slide's
   *  transform, the clock's clip). */
  styles?: readonly string[];
  /** Every `data-` attribute too. */
  data?: boolean;
  /** The element alone, none of its contents (a layer styled as it is). */
  shallow?: boolean;
  /** Not marked a ghost, nor inert (a drag's copy, an island lifted:
   *  styled as lifted, its own animations playing; a list item's exit,
   *  played by its class). */
  plain?: boolean;
}

export function copyOf<T extends Element>(el: T, options: CopyOptions = {}): T {
  const copy = el.cloneNode(!options.shallow) as T;
  const { strip = [], classes = [], styles = [], data = false } = options;
  for (const node of [copy, ...copy.querySelectorAll("*")]) {
    node.removeAttribute("id");
    for (const name of strip) node.removeAttribute(name);
    if (data)
      for (const attr of [...node.attributes])
        if (attr.name.startsWith("data-")) node.removeAttribute(attr.name);
    if (classes.length) node.classList.remove(...classes);
    const style = (node as HTMLElement).style;
    if (style) for (const name of styles) style.removeProperty(name);
  }
  copy.setAttribute("aria-hidden", "true");
  if (!options.plain) {
    copy.classList.add(GHOST);
    // A copy of an HTML element is one; inert and its style are its own.
    if (copy instanceof HTMLElement) {
      copy.inert = true;
      copy.style.pointerEvents = "none";
    }
  }
  return copy;
}

/** Each of `from`'s scrolled boxes' scroll given to the same box in its
 *  copy `to`, once that is laid out in the page: a copy starts scrolled to
 *  its top. */
export function keepScroll(from: Element, to: Element): void {
  const was = [from, ...from.querySelectorAll("*")];
  const now = [to, ...to.querySelectorAll("*")];
  was.forEach((box, i) => {
    if (!box.scrollTop && !box.scrollLeft) return;
    const copy = now[i];
    if (!copy) return;
    copy.scrollTop = box.scrollTop;
    copy.scrollLeft = box.scrollLeft;
  });
}
