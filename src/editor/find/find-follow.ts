import type { FindState } from "./find-query";

/**
 * Who hears the search change with the document: an edit, an undo or a
 * Replace All moves, adds and removes matches without the bar's asking,
 * and its count and buttons follow. Each editor tells it after an edit
 * that changed its search (`told`); each bar listens for its own editor.
 */
interface Follower {
  viewOf: () => unknown;
  listener: (find: FindState) => void;
}

const followers = new Set<Follower>();

/** `listener` hears the search of the view `viewOf` gives after each edit
 *  that changed it; until the returned function is called. */
export function followFind(
  viewOf: () => unknown,
  listener: (find: FindState) => void,
): () => void {
  const follower = { viewOf, listener };
  followers.add(follower);
  return () => followers.delete(follower);
}

/** `view`'s search, changed by an edit. */
export function tellFind(view: unknown, find: FindState): void {
  for (const follower of followers)
    if (follower.viewOf() === view) follower.listener(find);
}
