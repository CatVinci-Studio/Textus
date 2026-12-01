// Development and test builds only (its shapes are repeated in
// e2e/scroll-writes.ts): counts every write to a scroller's
// position, per animation frame, per scroller, and who made it. A whole-page
// change (a zoom, a width change, a picture loading) should move each
// scroller once per frame; two writers answering the same change show up
// as two writes in one frame. Read through `window.__scrollWrites`
// (e2e/scroll-writes.ts in the e2e flows, the WebKit runner the same way).
// Nothing is installed in a production build, so it costs nothing there.

/** One scroller's writes in one frame. */
export interface FrameWrites {
  frame: number;
  scroller: string;
  count: number;
  /** Who wrote, in order: the first stack frame outside this file. */
  writers: string[];
}

export interface ScrollWriteReport {
  frames: FrameWrites[];
  /** The most writes any one scroller took in one frame. */
  maxPerFrame: number;
  /** Writes by writer over the whole recording. */
  byWriter: Record<string, number>;
}

export interface ScrollWrites {
  start(): void;
  stop(): ScrollWriteReport;
}

/** A scroller's name in a report: its tab, its classes. */
function scrollerName(el: Element): string {
  if (el === document.scrollingElement) return "document";
  const tab = el.closest<HTMLElement>("[data-tab-id]")?.dataset.tabId;
  const classes = Array.from(el.classList).slice(0, 2).join(".");
  const name = `${el.tagName.toLowerCase()}${classes ? `.${classes}` : ""}`;
  return tab ? `${name}@${tab}` : name;
}

/** The stack frame `skip` frames in (past this file's own wrappers, which
 *  a bundle may rename): "function (file:line)". */
export function writerOf(stack: string | undefined, skip: number): string {
  const lines = (stack ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !/^Error\b/.test(line));
  const first = lines[skip] ?? "unknown";
  // V8 "at name (url:line:col)", JSC "name@url:line:col".
  const match =
    /^at (?:(.+?) \()?(.+?):(\d+):\d+\)?$/.exec(first) ??
    /^(.*?)@(.+?):(\d+):\d+$/.exec(first);
  if (!match) return first;
  const [, name, url, line] = match;
  const file = url.split(/[/\\]/).pop()?.split("?")[0] ?? url;
  return `${name || "anonymous"} (${file}:${line})`;
}

/** Records writes while started; `frame` advances with each frame. */
export function scrollWriteLog(now: () => number) {
  let on = false;
  const rows = new Map<string, FrameWrites>();
  return {
    get on() {
      return on;
    },
    start() {
      rows.clear();
      on = true;
    },
    note(el: Element, writer: string) {
      if (!on) return;
      const frame = now();
      const scroller = scrollerName(el);
      const key = `${frame} ${scroller}`;
      const row = rows.get(key) ?? { frame, scroller, count: 0, writers: [] };
      row.count++;
      row.writers.push(writer);
      rows.set(key, row);
    },
    stop(): ScrollWriteReport {
      on = false;
      const frames = [...rows.values()];
      rows.clear();
      const byWriter: Record<string, number> = {};
      for (const row of frames)
        for (const writer of row.writers)
          byWriter[writer] = (byWriter[writer] ?? 0) + 1;
      return {
        frames,
        maxPerFrame: Math.max(0, ...frames.map((row) => row.count)),
        byWriter,
      };
    },
  };
}

/** Wraps the setters and methods that move a scroller, on every element. */
export function installScrollWriteCounter(): void {
  if (!import.meta.env.DEV) return;
  const w = window as unknown as { __scrollWrites?: ScrollWrites };
  if (w.__scrollWrites) return;
  let frame = 0;
  const tick = () => {
    frame++;
    if (log.on) requestAnimationFrame(tick);
  };
  const log = scrollWriteLog(() => frame);
  const note = (el: Element) => {
    // Past `note` and the setter or method that called it.
    if (log.on) log.note(el, writerOf(new Error().stack, 2));
  };
  const proto = Element.prototype;
  for (const key of ["scrollTop", "scrollLeft"] as const) {
    const own = Object.getOwnPropertyDescriptor(proto, key);
    if (!own?.set || !own.get) continue;
    const { get, set } = own;
    Object.defineProperty(proto, key, {
      ...own,
      get,
      set(this: Element, value: number) {
        note(this);
        set.call(this, value);
      },
    });
  }
  for (const key of ["scrollTo", "scrollBy"] as const) {
    const own = proto[key] as ((...args: unknown[]) => void) | undefined;
    if (!own) continue;
    proto[key] = function (this: Element, ...args: unknown[]) {
      note(this);
      own.apply(this, args);
    } as Element[typeof key];
  }
  // scrollIntoView moves whichever scrollers hold the element: each one
  // that moved is counted.
  const intoView = proto.scrollIntoView;
  if (intoView)
    proto.scrollIntoView = function (this: Element, ...args: unknown[]) {
      if (!log.on) return intoView.apply(this, args as never);
      const writer = writerOf(new Error().stack, 1);
      const held: [Element, number, number][] = [];
      for (let el = this.parentElement; el; el = el.parentElement)
        held.push([el, el.scrollTop, el.scrollLeft]);
      intoView.apply(this, args as never);
      for (const [el, top, left] of held)
        if (el.scrollTop !== top || el.scrollLeft !== left)
          log.note(el, writer);
    };
  w.__scrollWrites = {
    start() {
      // The counting frame runs first in each frame from then on: it is
      // asked for before anything the frame's callbacks ask for.
      if (!log.on) requestAnimationFrame(tick);
      log.start();
    },
    stop: () => log.stop(),
  };
}
