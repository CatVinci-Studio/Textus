import { Scope } from "./scope";

// Each open tab's scope: what is kept for a tab (what its editor left, its
// zoom, its page's state, editors waiting to be built) is let go by it as
// the tab closes, so closing a tab needn't know every store that keeps one.

const tabs = new Map<string, { scope: Scope; owned: Set<string> }>();
/** Tabs closed: an id is never used again, and a late caller for one
 *  keeps nothing. */
const closed = new Set<string>();

function entry(tabId: string) {
  let found = tabs.get(tabId);
  if (!found) {
    found = { scope: new Scope("tab"), owned: new Set() };
    tabs.set(tabId, found);
  }
  return found;
}

/** `tabId`'s scope, disposed as the tab closes. */
export const tabScope = (tabId: string): Scope => entry(tabId).scope;

/** `forget` runs as `tabId` closes: once for each `what`, however often a
 *  store keeping something for the tab asks. A tab closed already (a late
 *  caller) keeps nothing: `forget` runs at once, and the answer is false -
 *  nothing is to be kept for it. */
export function forgetWithTab(
  tabId: string,
  what: string,
  forget: () => void,
): boolean {
  if (closed.has(tabId)) {
    forget();
    return false;
  }
  const { scope, owned } = entry(tabId);
  if (owned.has(what)) return true;
  owned.add(what);
  scope.add(forget);
  return true;
}

/** The tab closed: everything kept for it goes. */
export function closeTabScope(tabId: string): void {
  closed.add(tabId);
  const found = tabs.get(tabId);
  if (!found) return;
  tabs.delete(tabId);
  found.scope.dispose();
}
