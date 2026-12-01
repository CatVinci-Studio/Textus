// What the page holds, read from inside it: the DOM's size, each live
// editor's document and undo history, the app's table of caches and kept
// state (src/utils/memory-table.ts) and, in Chromium, the JS heap. Page
// functions, for `page.evaluate` (Playwright) and `host.evaluate` (the
// WebKit runner) alike; the bench build hands the editor class over
// (scripts/bench-engine-build.mjs).

interface HistorySize {
  /** Undo and redo events (a Replace All is one). */
  events: number;
  /** Steps in them, and the replacements a Replace All step holds. */
  steps: number;
  replacements: number;
  /** Characters of document the steps keep to put back. */
  chars: number;
}

interface EditorSize {
  /** The document's size, ProseMirror's count (about its characters). */
  size: number;
  history: HistorySize | null;
}

export interface PageMemory {
  dom: number;
  /** Chromium's JS heap in use, MB; null elsewhere. */
  heapMB: number | null;
  editors: EditorSize[];
  holders: Record<string, { entries: number; chars?: number }>;
}

/** Init script: keeps a weak list of every ProseMirror view the page makes,
 *  from the bench build's `globalThis.__benchPM`. */
export function watchEditors() {
  type View = { isDestroyed?: boolean; state: unknown };
  const g = globalThis as unknown as Record<string, unknown> & {
    __benchViews?: WeakRef<View>[];
  };
  const views: WeakRef<View>[] = (g.__benchViews = []);
  let held: { EditorView: { prototype: Record<string, unknown> } } | undefined;
  Object.defineProperty(g, "__benchPM", {
    configurable: true,
    get: () => held,
    set(value: typeof held) {
      held = value;
      const proto = value!.EditorView.prototype;
      const was = proto.updateStateInner as (...args: unknown[]) => unknown;
      const seen = new WeakSet<object>();
      proto.updateStateInner = function (this: View, ...args: unknown[]) {
        if (!seen.has(this)) {
          seen.add(this);
          views.push(new WeakRef(this));
        }
        return was.apply(this, args);
      };
    },
  });
}

/** The page's memory as the app sees it (see `PageMemory`). */
export function pageMemory(): PageMemory {
  type Step = {
    slice?: { size: number };
    /** Replace All's, packed (packed-replacements.ts): how many, and
     *  the text they put back in one string. */
    replacements?: { count: number; text: string };
  };
  type Branch = {
    eventCount: number;
    items: { forEach(f: (item: { step?: Step }) => void): void };
  };
  type State = {
    doc: { content: { size: number } };
    plugins: { spec: { config?: { newGroupDelay?: unknown } } }[];
  };
  type Plugin = { getState(state: State): unknown };
  const g = globalThis as unknown as {
    __benchViews?: WeakRef<{ isDestroyed?: boolean; state: State }>[];
    __textusMemory?: () => PageMemory["holders"];
  };
  const history = (state: State): HistorySize | null => {
    const plugin = state.plugins.find(
      (p) => p.spec.config?.newGroupDelay !== undefined,
    ) as unknown as Plugin | undefined;
    const at = plugin?.getState(state) as
      { done: Branch; undone: Branch } | undefined;
    if (!at) return null;
    const size: HistorySize = {
      events: 0,
      steps: 0,
      replacements: 0,
      chars: 0,
    };
    for (const branch of [at.done, at.undone]) {
      size.events += branch.eventCount;
      branch.items.forEach(({ step }) => {
        if (!step) return;
        size.steps++;
        size.chars += step.slice?.size ?? 0;
        size.replacements += step.replacements?.count ?? 0;
        size.chars += step.replacements?.text.length ?? 0;
      });
    }
    return size;
  };
  const editors = (g.__benchViews ?? [])
    .map((ref) => ref.deref())
    .filter((view) => view && !view.isDestroyed)
    .map((view) => ({
      size: view!.state.doc.content.size,
      history: history(view!.state),
    }));
  const heap = (
    performance as unknown as { memory?: { usedJSHeapSize: number } }
  ).memory;
  return {
    dom: document.getElementsByTagName("*").length,
    heapMB: heap ? Math.round(heap.usedJSHeapSize / 1048576) : null,
    editors,
    holders: g.__textusMemory?.() ?? {},
  };
}
