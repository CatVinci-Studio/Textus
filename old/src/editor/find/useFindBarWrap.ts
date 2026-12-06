import { useLayoutEffect, type RefObject } from "react";

const px = (value: string) => parseFloat(value) || 0;

/** The width the bar needs to lay each row out on one line: the toggle,
 *  the field at its least, and the widest row of buttons. */
function neededWidth(bar: HTMLElement): number {
  const q = (selector: string) => bar.querySelector<HTMLElement>(selector);
  const chevron = q(".find-replace-chevron");
  const field = q(".find-replace-field");
  if (!chevron || !field) return 0;
  let navs = 0;
  for (const nav of bar.querySelectorAll<HTMLElement>(".find-replace-nav")) {
    const parts = [...nav.children] as HTMLElement[];
    const gap = px(getComputedStyle(nav).columnGap);
    const width =
      parts.reduce((sum, part) => sum + part.offsetWidth, 0) +
      gap * Math.max(0, parts.length - 1);
    navs = Math.max(navs, width);
  }
  const style = getComputedStyle(bar);
  return (
    chevron.offsetWidth +
    px(style.columnGap) +
    px(getComputedStyle(field).minWidth) +
    px(getComputedStyle(bar.querySelector(".find-replace-rows")!).columnGap) +
    navs +
    px(style.paddingLeft) +
    px(style.paddingRight) +
    px(style.borderLeftWidth) +
    px(style.borderRightWidth)
  );
}

/** Marks the bar `data-wrap` when its island is too narrow for a row on
 *  one line, so the stylesheet falls back to buttons wrapped under the
 *  field. Straight on the element: nothing to render again. */
export function useFindBarWrap(
  bar: RefObject<HTMLElement | null>,
  /** What the buttons say: their widths change with it. */
  textKey: string,
) {
  useLayoutEffect(() => {
    const el = bar.current;
    const island = el?.offsetParent;
    if (!el || !island) return;
    const update = () => {
      // The widest the bar may be, which its max-width clamps to.
      const was = el.style.width;
      el.style.width = "100000px";
      const room = el.offsetWidth;
      el.style.width = was;
      el.toggleAttribute("data-wrap", neededWidth(el) > room + 0.5);
    };
    update();
    const watch = new ResizeObserver(update);
    watch.observe(island);
    watch.observe(el);
    return () => watch.disconnect();
  }, [bar, textKey]);
}
