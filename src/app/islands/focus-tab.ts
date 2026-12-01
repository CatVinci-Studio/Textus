import { tabElement } from "../../engine/layout/tab-element";
import {
  editorIsBuilt,
  focusTabEditor,
  whenEditorBuilt,
} from "../../editor/tab-editor";
import { tabInUse, windowLayout } from "../../engine/layout/store";
import { panesOf } from "../../engine/layout/tree";
import { mayTakeKeys } from "../../editor/take-keys";
import { createSubscribers } from "../../utils/store";
import { focusLost, focusQuietly } from "../../engine/controls/focus-return";

/**
 * The focus put in a tab brought to the front - when what takes it exists,
 * never a number of frames later: a document's editor the moment it is
 * built (tab-editor.ts); anything else once the islands have drawn the tab
 * (DocumentViews' commit, tabsDrawn); with nothing to type in yet, its
 * tab's pill, until a field to type in is drawn in it.
 */

/** What takes the keys in a tab besides a document's editor: its source,
 *  the AI's box. */
const TYPED_IN = ".cm-content, textarea";

const drawn = createSubscribers();
/** The tabs in front of their islands as last drawn. */
let drawnInFront = new Set<string | null>();

/** The islands have committed what they draw (DocumentViews). */
export function tabsDrawn(): void {
  drawnInFront = new Set(panesOf(windowLayout().root).map((p) => p.front));
  drawn.publish();
}

/** Runs `then` once the islands next commit what they draw. */
export function afterTabsDrawn(then: () => void): () => void {
  const stop = drawn.subscribe(() => {
    stop();
    then();
  });
  return stop;
}

/** What still waits for the last tab asked: let go when another is. */
let waiting = () => {};

/** The focus is lost, or on what went out of sight with the view. */
const focusGone = () =>
  focusLost() || (document.activeElement as HTMLElement).offsetParent === null;

const pillOf = (tabId: string) =>
  document.querySelector<HTMLElement>(
    `.tab-pill[data-tab="${CSS.escape(tabId)}"]`,
  );

/** Puts the focus in `tabId`'s content. `keyed`: it came by a key, so a
 *  pill taking it shows the keyboard's ring. `onlyIfLost`: only where the
 *  focus would be lost with the view that went out of sight. */
export function focusTab(
  tabId: string,
  keyed: boolean,
  onlyIfLost = false,
): void {
  waiting();
  waiting = () => {};
  const mayTake = () => (!onlyIfLost || focusGone()) && mayTakeKeys();
  if (mayTake() && focusTabEditor(tabId)) return;
  const pill = () => document.activeElement === pillOf(tabId);
  const stops: (() => void)[] = [];
  waiting = () => stops.splice(0).forEach((stop) => stop());
  // An editor not built yet, or going with a view being rebuilt, takes the
  // keys as it is built; one built that may not take them now (a phone's
  // keyboard down) waits for no later rebuild.
  if (mayTake() || !editorIsBuilt(tabId))
    stops.push(
      whenEditorBuilt(tabId, () => {
        if (tabInUse() === tabId && (focusGone() || pill()))
          focusTabEditor(tabId);
      }),
    );
  /** `committed`: the islands have just drawn what is in front. */
  const place = (committed: boolean) => {
    // Another tab is in use by now (a click elsewhere): the keys are its.
    if (tabInUse() !== tabId) return waiting();
    const view = tabElement(tabId);
    // Drawn in front already (an island beside), or just now.
    if (!view || (!committed && !drawnInFront.has(tabId))) return;
    stopDrawn();
    // A document's: its editor takes them when built, or did.
    if (view!.querySelector(".editor-scroll")) return;
    if (!mayTake()) return waiting();
    const target = view!.querySelector<HTMLElement>(TYPED_IN);
    // An editor still being built (a source view rebuilt for another
    // mode) takes them over as it is, from a field gone with the old view.
    if (target) return focusQuietly(target);
    const holder = pillOf(tabId);
    if (holder) focusQuietly(holder, keyed);
    // A field to type in drawn later (the AI's box, loaded) takes them on.
    const fields = new MutationObserver(() => {
      const field = view!.querySelector<HTMLElement>(TYPED_IN);
      if (!field) return;
      waiting();
      if (tabInUse() === tabId && (focusGone() || pill())) focusQuietly(field);
    });
    fields.observe(view!, { childList: true, subtree: true });
    stops.push(() => fields.disconnect());
    // Watched only while the tab is in front: a tab with no field (a
    // page's) would keep it until the next tab asked.
    stops.push(
      drawn.subscribe(() => {
        if (tabInUse() !== tabId) waiting();
      }),
    );
  };
  const stopDrawn = drawn.subscribe(() => place(true));
  stops.push(stopDrawn);
  place(false);
}
