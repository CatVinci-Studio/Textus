import { Scope } from "./scope";

// Each open tab's scope: what is kept for a tab (what its editor left, its
// zoom, its page's state, editors waiting to be built) is let go by it as
// the tab closes, so closing a tab needn't know every store that keeps one.

const tabs = new Map<string, { scope: Scope; owned: Set<string> }>();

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
 *  store keeping something for the tab asks. */
export function forgetWithTab(
  tabId: string,
  what: string,
  forget: () => void,
): void {
  const { scope, owned } = entry(tabId);
  if (owned.has(what)) return;
  owned.add(what);
  scope.add(forget);
}

/** The tab closed: everything kept for it goes. */
export function closeTabScope(tabId: string): void {
  const found = tabs.get(tabId);
  if (!found) return;
  tabs.delete(tabId);
  found.scope.dispose();
}
