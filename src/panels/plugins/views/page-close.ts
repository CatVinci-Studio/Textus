import { DEADLINES } from "../deadlines";
import type { FrameLink } from "../host/frames";
import { closingWebview, webviewConnected } from "./webviews";

/**
 * Closes a page's frame so nothing it says on its way out is lost: the
 * frame leaves first, while its link is open - the page's own `pagehide`
 * runs then, and what it sends there (a drawing's last save) is posted
 * before `remove()` returns - then the link closes once that has been
 * heard, and the webview is let go only after its plugin handled it
 * (`heard`). Never by React's order of cleanups: a frame can't outlive
 * being taken out of the page, so the window can't ask it first.
 */
export function closePage(
  id: string,
  frame: HTMLIFrameElement,
  link: FrameLink,
  heard: Set<Promise<unknown>>,
): void {
  webviewConnected(id, null);
  frame.remove();
  const done = wait().then(() => {
    link.close();
    return Promise.race([Promise.all(heard), wait()]);
  });
  closingWebview(id, done);
}

const wait = () =>
  new Promise((resolve) => setTimeout(resolve, DEADLINES.pageClose));

/** Passes on what `pass` returns as heard until it settles. */
export function hearing(
  heard: Set<Promise<unknown>>,
  pass: () => Promise<unknown>,
): void {
  const passed = pass();
  heard.add(passed);
  void passed.finally(() => heard.delete(passed));
}
