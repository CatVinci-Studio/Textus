import type { CallOptions } from "./host/rpc";

/**
 * How long the window waits for each kind of answer from a plugin, in one
 * place. A call past its budget is called off on the plugin's side too
 * (rpc.ts), so a slow plugin stops working on an answer no one reads.
 */
export const DEADLINES = {
  /** A paste or drop handler, before the next is asked. */
  answer: 1500,
  hover: 1500,
  outline: 1500,
  decorate: 1500,
  /** Slips are asked as the document rests: late ones keep their last. */
  diagnose: 200,
  /** Per plugin, for both runs of its onWillSave. */
  willSave: 1000,
  willExport: 2000,
  convention: 5000,
  inline: 5000,
  /** A note's embed: past it, the embed shows as its link's chip. */
  embed: 3000,
  /** A remote folder's file provider, over the network. */
  provider: 60_000,
  databaseView: 5000,
  /** A webview's picture for an export, its page's loading included. */
  picture: 10_000,
  /** A view's provider, registered by the plugin after its activate. */
  register: 10_000,
  /** A plugin's activate. */
  activate: 10_000,
  /** A plugin's deactivate, before its frame is removed. */
  deactivate: 1000,
  /** A page's frame closed: what it sends as it goes (its last save) is
   *  still heard this long. */
  pageClose: 1000,
  /** A background job's run. */
  job: 30_000,
} as const;

export type Budget = keyof typeof DEADLINES;

/** Options for a call given `budget` from now. */
export function within(budget: Budget): CallOptions {
  return { deadline: Date.now() + DEADLINES[budget] };
}
