import { useSyncExternalStore } from "react";
import { createSubscribers } from "../../../platform/utils/store";

/** Files dragged over the documents that will open as tabs of island
 *  `pane`: a room for each (`titles`, in order) in that row, from `index`
 *  among the tabs there. The files' own pill follows the pointer, so the
 *  rooms are only outlines. */
export interface IncomingTab {
  pane: string;
  titles: readonly string[];
  index: number;
}

let current: IncomingTab | null = null;
const heard = createSubscribers();

export function setIncomingTab(next: IncomingTab | null): void {
  if (
    current === next ||
    (current &&
      next &&
      current.pane === next.pane &&
      current.titles.join("\n") === next.titles.join("\n") &&
      current.index === next.index)
  )
    return;
  current = next;
  heard.publish();
}

/** The tab coming into a row, if any. */
export function useIncomingTab(): IncomingTab | null {
  return useSyncExternalStore(heard.subscribe, () => current);
}
