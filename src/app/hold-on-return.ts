import { thisWindow } from "../platform/this-window";
import { unlistenAll } from "../platform/events";
import { ownerOf } from "../engine/scroll/scroll-owner";

/**
 * Coming back to the window from another app leaves each of `scrollers`
 * where it was being read: the webview, giving the editor its focus back,
 * scrolls to the caret (at the end, say, while the reader was further up).
 * Each scroller's owner takes that scroll back until the reader's first
 * input (engine/scroll/scroll-owner.ts `guard`). The returned function
 * stops it.
 */
export function holdOnReturn(scrollers: string): () => void {
  let kept = new Map<HTMLElement, number>();
  // Read while away too: a Mac scrolls a window in the background, and
  // where the reader took it is where it stays. A hidden one (no height)
  // has no place to keep.
  const follow = (e: Event) => {
    const el = e.target;
    if (el instanceof HTMLElement && kept.has(el)) kept.set(el, el.scrollTop);
  };
  const keep = () => {
    kept = new Map(
      [...document.querySelectorAll<HTMLElement>(scrollers)]
        .filter((el) => el.clientHeight > 0)
        .map((el) => [el, el.scrollTop]),
    );
    document.addEventListener("scroll", follow, true);
  };
  // The page's focus comes back before the window says so: from then on a
  // scroll is the webview's, not the reader's.
  const unfollow = () => document.removeEventListener("scroll", follow, true);
  window.addEventListener("focus", unfollow, true);
  const back = () => {
    unfollow();
    for (const [el, top] of kept)
      if (el.isConnected) ownerOf(el)?.guard(() => {}, top);
    kept = new Map();
  };
  // The window's own focus, not the page's: a plugin's frame taking the
  // keys is not leaving.
  const unlisten = thisWindow().onFocusChanged(({ payload: focused }) =>
    focused ? back() : keep(),
  );
  return () => {
    unfollow();
    window.removeEventListener("focus", unfollow, true);
    unlistenAll(unlisten)();
  };
}
