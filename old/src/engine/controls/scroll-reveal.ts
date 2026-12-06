/** The scrollers whose bar shows only while they move: those marked
 *  `tx-scroll-reveal` (a page's own scroller), and CodeMirror's inside a
 *  marked one. design-system.css hides their bars by the same rule. */
const REVEAL_SELECTOR = ".tx-scroll-reveal, .tx-scroll-reveal .cm-scroller";

/**
 * Marks each scroller matching `selector` `is-scrolling` while it scrolls
 * and a moment after, which the CSS shows its bar by. One capture-phase
 * listener serves every scroller, since scroll doesn't bubble. A plugin's
 * page runs this same function as source (host/frames.ts), so it must stay
 * self-contained: no imports, nothing from outside its body.
 */
export function revealScrollBars(selector: string): void {
  /** How long the bar stays after the last scroll step. */
  const HIDE_AFTER_MS = 900;
  const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
  document.addEventListener(
    "scroll",
    (event) => {
      // The page's own scroll comes from the document.
      const el =
        event.target === document ? document.documentElement : event.target;
      if (!(el instanceof Element) || !el.matches(selector)) return;
      el.classList.add("is-scrolling");
      clearTimeout(timers.get(el));
      timers.set(
        el,
        setTimeout(() => el.classList.remove("is-scrolling"), HIDE_AFTER_MS),
      );
    },
    { capture: true, passive: true },
  );
}

/** A page's scrollbar shows while it scrolls and fades after. */
export function installScrollReveal(): void {
  revealScrollBars(REVEAL_SELECTOR);
}
