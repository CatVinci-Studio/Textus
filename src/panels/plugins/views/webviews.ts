import { forgetWithTab } from "../../../platform/utils/tab-scope";
import type { Endpoint } from "../host/rpc";
import { createSubscribers } from "../../../platform/utils/store";
import { BoundedCache } from "../../../platform/utils/bounded-cache";
import { DEADLINES } from "../deadlines";
import { holdsMemory, mapSize } from "../../../platform/utils/memory-table";

/**
 * The webviews plugins have open, by id. A webview's state is kept by its
 * `key` (the view, or the tab), so a panel closed and reopened finds it.
 */
export type WebviewKind =
  "sidebar" | "view" | "editor" | "settings" | "codeBlock" | "floating";

export interface WebviewRecord {
  id: string;
  plugin: string;
  kind: WebviewKind;
  key: string;
  /** The page, its resources in place; null until the plugin sets it. */
  html: string | null;
  title?: string;
  /** The file a custom editor shows. */
  resource?: string;
  /** The frame's channel, while one is connected. */
  endpoint: Endpoint | null;
  /** The messages posted to the page, each sent once it is connected, in
   *  the order posted. */
  posted: Promise<void>;
  /** Let go by what showed it, its page still closing (`closingWebview`). */
  gone?: boolean;
}

const records = new Map<string, WebviewRecord>();
const states = new Map<string, unknown>();
/** Code blocks' states apart, the latest few: a key per block ever drawn,
 *  none of which a tab's closing forgets. */
const blockStates = new BoundedCache<string, unknown>({
  name: "plugin views: block states",
  // Each small: the count bounds it first.
  maxEntries: 500,
  maxBytes: 512 * 1024,
  weigh: (key, state) =>
    key.length * 2 + (typeof state === "string" ? state.length * 2 : 256),
  release: "never",
});
holdsMemory("plugin views: records", () => mapSize(records, () => 0));
holdsMemory("plugin views: states", () => mapSize(states, () => 0));
const subscribers = createSubscribers();

function changed() {
  subscribers.publish();
}

export const subscribeWebviews = subscribers.subscribe;

/** Webview `id`'s page as useSyncExternalStore reads it: a view of one
 *  draws again when its own page changes, not when any other does. */
export function webviewHtml(id: string | null): string | null {
  return (id && records.get(id)?.html) ?? null;
}

let counter = 0;

export function createWebview(
  plugin: string,
  kind: WebviewKind,
  key: string,
  resource?: string,
): WebviewRecord {
  const record: WebviewRecord = {
    id: `wv-${++counter}-${Math.random().toString(36).slice(2, 8)}`,
    plugin,
    kind,
    key,
    html: null,
    resource,
    endpoint: null,
    posted: Promise.resolve(),
  };
  records.set(record.id, record);
  changed();
  return record;
}

export function webview(id: string): WebviewRecord | undefined {
  return records.get(id);
}

/** The webview shown under `key` (a tab's id, a view's), if any. */
export function webviewForKey(key: string): WebviewRecord | undefined {
  return [...records.values()].find((r) => r.key === key && !r.gone);
}

export function webviewsOf(plugin: string): WebviewRecord[] {
  return [...records.values()].filter((r) => r.plugin === plugin && !r.gone);
}

export function setWebviewHtml(id: string, html: string): void {
  const record = records.get(id);
  if (!record) return;
  record.html = html;
  changed();
}

export function setWebviewTitle(id: string, title: string): void {
  const record = records.get(id);
  if (!record) return;
  record.title = title;
  changed();
}

/** Posts to the page once its frame is connected. */
export function postToWebview(id: string, message: unknown): void {
  const record = records.get(id);
  if (!record) return;
  record.posted = record.posted
    .then(() => whenConnected(id))
    .then((endpoint) => endpoint?.notify("message", { message }));
}

/** The webview's frame once it is connected; null when the webview goes,
 *  or `deadline` (as Date.now() counts) passes first. */
function whenConnected(
  id: string,
  deadline = Infinity,
): Promise<Endpoint | null> {
  const record = records.get(id);
  if (!record || record.endpoint)
    return Promise.resolve(record?.endpoint ?? null);
  return new Promise((resolve) => {
    const done = (endpoint: Endpoint | null) => {
      clearTimeout(timer);
      stop();
      resolve(endpoint);
    };
    const timer =
      deadline === Infinity
        ? undefined
        : setTimeout(() => done(null), deadline - Date.now());
    const stop = subscribeWebviews(() => {
      const record = records.get(id);
      if (!record) done(null);
      else if (record.endpoint) done(record.endpoint);
    });
  });
}

/** How the webview's page looks, for an export: an SVG's markup or an
 *  image's data: URL; null when the page gives none within `ms`. */
export async function webviewPicture(
  id: string,
  theme: "light" | "dark",
  ms = DEADLINES.picture,
): Promise<string | null> {
  const deadline = Date.now() + ms;
  const endpoint = await whenConnected(id, deadline);
  if (!endpoint) return null;
  const answer = await endpoint
    .call("export", { theme }, { deadline })
    .catch(() => null);
  return typeof answer === "string" ? answer : null;
}

export function webviewConnected(id: string, endpoint: Endpoint | null): void {
  const record = records.get(id);
  if (!record) return;
  record.endpoint = endpoint;
  changed();
}

export function webviewState(key: string): unknown {
  return blockStates.get(key) ?? states.get(key);
}

export function setWebviewState(key: string, state: unknown): void {
  const block = [...records.values()].some(
    (r) => r.key === key && r.kind === "codeBlock",
  );
  if (block) blockStates.set(key, state);
  else {
    // A tab's page closed for good: its state goes with it.
    const tabId = key.startsWith(TAB) ? key.slice(TAB.length) : null;
    if (tabId && !forgetWithTab(tabId, "webview", () => states.delete(key)))
      return;
    states.set(key, state);
  }
}

/** The key a tab's own page keeps its state by. */
const TAB = "tab:";

/** The pages whose frames are closing, by webview: done once what each
 *  said as it went has reached its plugin. */
const closing = new Map<string, Promise<unknown>>();

/** Webview `id`'s page is closing until `done`: the webview is let go
 *  only then, so a last save the page sends on its way out still finds
 *  it, at the plugin too. */
export function closingWebview(id: string, done: Promise<unknown>): void {
  const settled = done.catch(() => {});
  closing.set(id, settled);
  void settled.then(() => {
    if (closing.get(id) === settled) closing.delete(id);
  });
}

/** Let go of webview `id` once its page has closed: `release` at once if
 *  none is closing. The record is gone from lookups meanwhile. */
export function releaseWebview(
  id: string,
  release: (record: WebviewRecord) => void,
): void {
  const record = records.get(id);
  if (!record) return;
  record.gone = true;
  const done = closing.get(id);
  const remove = () => {
    const removed = removeWebview(id);
    if (removed) release(removed);
  };
  if (done) void done.then(remove);
  else remove();
}

/** Forgets a webview; its state stays with its key. */
export function removeWebview(id: string): WebviewRecord | undefined {
  const record = records.get(id);
  if (!record) return undefined;
  records.delete(id);
  record.endpoint = null;
  changed();
  return record;
}
