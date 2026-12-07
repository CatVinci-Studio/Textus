import { focusTab } from "./focus-tab";
import { subscribeSplit, tabInUse } from "../../ui/layout/store";
import { useEffect } from "react";
import { watchIslandNumbers } from "../../ui/layout/island-numbers";
import { modIsMeta } from "../../platform/os";
import { lastInput } from "../../platform/utils/keys/input-modality";

/**
 * The islands' numbers (engine/layout/island-numbers.ts) in this window:
 * ⌘ held shows them, and a number pressed brings that island's tab to the
 * front with the focus in it.
 */
export function useIslandNumbers(setActiveTabId: (id: string) => void): void {
  useEffect(
    () =>
      watchIslandNumbers(modIsMeta(), (tabId) => {
        setActiveTabId(tabId);
        focusTab(tabId, true);
      }),
    [setActiveTabId],
  );
  // Any other way a tab comes to the front (Ctrl+Tab, closing one, a new
  // one): the focus follows where it would otherwise be lost with the view
  // that went out of sight.
  useEffect(() => {
    let was = tabInUse();
    return subscribeSplit(() => {
      const now = tabInUse();
      if (now === was) return;
      was = now;
      // A tab closed by a click brings the next to the front with no
      // keyboard ring.
      focusTab(now, lastInput() === "key", true);
    });
  }, []);
}
