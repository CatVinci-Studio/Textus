import {
  useLayoutEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  givingWayNow,
  setSidebarRoom,
  sidebarGaveWay,
  useIslandsNeed,
} from "../../ui/frame/frame-store";

/**
 * The sidebar steps aside when the window grows too narrow for it and the
 * islands at their least, rather than squeezing them all (VS Code's side
 * bar snaps away the same way), and comes back when there is room again.
 * The window narrowing puts it away, and a split made into too little room
 * once its panels have folded; opening the AI beside it, or opening it by
 * hand in a narrow window, leaves it where it is.
 */
export function useNarrowSidebar(
  open: boolean,
  setOpen: Dispatch<SetStateAction<boolean>>,
  room: number,
  sidebar: number,
  /** Panels folded for room come back before it does (useNarrowIslands). */
  wait = false,
): void {
  const need = useIslandsNeed();
  const fits = room - sidebar >= need;
  const before = useRef({ fits, room, open });
  const putAway = useRef(false);
  // Brought back by this, not by hand: open, it may turn out not to fit
  // after all (the room and its own width are others open than shut), and
  // is put away again until there is more room or less need than then.
  const broughtBack = useRef(false);
  const noRoomAt = useRef<{ room: number; need: number } | null>(null);
  // Before paint, or the window shows it squeezed for a frame.
  useLayoutEffect(() => {
    // What putting it aside would give a split (frame-store).
    setSidebarRoom(open && room !== Infinity ? sidebar : 0);
    const was = before.current;
    // A phone's sidebar is pushed in by hand: one put away before the
    // layout turned into the phone's stays shut.
    if (room === Infinity) putAway.current = false;
    const forSplit = givingWayNow() === "sidebar";
    if (forSplit) sidebarGaveWay();
    const cameBack = broughtBack.current && open && !was.open;
    if (open) broughtBack.current = false;
    const tried = noRoomAt.current;
    if (!fits && cameBack) {
      putAway.current = true;
      noRoomAt.current = { room: was.room, need };
      setOpen(false);
    } else if (!fits && open && ((was.fits && room < was.room) || forSplit)) {
      putAway.current = true;
      setOpen(false);
    } else if (
      fits &&
      putAway.current &&
      !wait &&
      (!tried || room > tried.room || need < tried.need)
    ) {
      putAway.current = false;
      noRoomAt.current = null;
      if (!open) {
        broughtBack.current = true;
        setOpen(true);
      }
    }
    before.current = { fits, room, open };
    // Each fold for a split changes the need: the sidebar's turn is heard.
  }, [fits, need, room, sidebar, open, setOpen, wait]);
}
