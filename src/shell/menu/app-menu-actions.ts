import type { MenuAction } from "../../ui/registry/menu/app-menu-model";
import { runAppCommand } from "../../ui/registry/commands";
import { hasAppMenu } from "../../platform/capabilities";
import { emitMenuEvent, runMenuItemHere } from "../../platform/menu-events";

/** Runs a menu entry's action as a click on it would: a native id through
 *  the backend, a local one here. */
export function runMenuAction(action: MenuAction): void {
  // The OS's own (Undo, Copy, Full Screen), run on this side: their native
  // twins are predefined items with no id to fire.
  if ("local" in action) runAppCommand(action.local);
  else if (!hasAppMenu) emitMenuEvent(action.native);
  else
    void runMenuItemHere(action.native).catch(() => {
      // A failed menu command is the backend's to report.
    });
}

/** Whether `action` opens a field to type in (Find, Replace). */
export function opensField(action: MenuAction): boolean {
  return (
    "native" in action &&
    (action.native === "find-replace" || action.native === "replace")
  );
}
