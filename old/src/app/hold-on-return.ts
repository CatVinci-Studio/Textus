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
  const unfollow = () => document.removeEventListener("scroll", follow, true);
  const back = () => {
    unfollow();
    for (const [el, top] of kept)
      if (el.isConnected) ownerOf(el)?.guard(() => {}, top, true);
    kept = new Map();
  };
  // Back as the page's focus comes back, in the DOM's own focus event:
  // before the webview's scroll to the caret, and before the reader's
  // first press, which the window's event (over IPC) could come after -
  // the guard would then hold the page against that press. Only once the
  // window was left (kept), and with the window in front.
  const returned = () => {
    if (kept.size > 0 && document.hasFocus()) back();
  };
  window.addEventListener("focus", returned, true);
  // Leaving is the window's own blur, not the page's: a plugin's frame
  // taking the keys is not leaving. Its focus is the fallback return.
  const unlisten = thisWindow().onFocusChanged(({ payload: focused }) =>
    focused ? back() : keep(),
  );
  return () => {
    unfollow();
    window.removeEventListener("focus", returned, true);
    unlistenAll(unlisten)();
  };
}
