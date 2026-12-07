// Every heavy part of the app loads the first time it is needed (mermaid,
// KaTeX, a language's strings, Settings). A "warm" part loads in the
// background once the window is idle, so its first open doesn't wait.

import { IDLE_WAIT_MS } from "../utils/timing";

export interface LazyModule<T> {
  readonly name: string;
  /** The module, loaded on the first call and shared after. A failed load
   *  is forgotten, so the next call tries again. */
  load(): Promise<T>;
  /** The module if it has loaded, for code that can go without it. */
  peek(): T | undefined;
  /** Forgets this module (a plugin turned off), so a later lazyModule under its
   *  name starts afresh. */
  drop(): void;
}

interface Entry {
  module: LazyModule<unknown>;
  warm: boolean;
  /** Warmed before the other warm parts. */
  first: boolean;
  loaded: boolean;
}

const entries = new Map<string, Entry>();

/** Declares a part of the app that loads on first use. `name` identifies it
 *  in loadedModules, which e2e and the startup budget read. */
export function lazyModule<T>(
  name: string,
  loader: () => Promise<T>,
  options: { warm?: boolean | "first" } = {},
): LazyModule<T> {
  let pending: Promise<T> | null = null;
  let value: T | undefined;
  const module: LazyModule<T> = {
    name,
    load() {
      pending ??= loader().then(
        (loaded) => {
          value = loaded;
          const entry = entries.get(name);
          if (entry?.module === module) entry.loaded = true;
          return loaded;
        },
        (err: unknown) => {
          pending = null;
          throw err;
        },
      );
      return pending;
    },
    peek: () => value,
    drop() {
      if (entries.get(name)?.module === module) entries.delete(name);
    },
  };
  entries.set(name, {
    module: module as LazyModule<unknown>,
    warm: !!options.warm,
    first: options.warm === "first",
    loaded: false,
  });
  if (options.warm && warming) scheduleWarm();
  return module;
}

/** The parts loaded so far, by name. */
export function loadedModules(): string[] {
  return [...entries.values()]
    .filter((entry) => entry.loaded)
    .map((entry) => entry.module.name);
}

// For e2e: what a development build has loaded.
if (import.meta.env?.DEV)
  (globalThis as { __loadedModules?: () => string[] }).__loadedModules =
    loadedModules;

let warming = false;
let scheduled = false;

/** From now on, warm parts load one at a time whenever the window is idle.
 *  Called once the first document has painted. */
export function startWarming(): void {
  warming = true;
  scheduleWarm();
}

function scheduleWarm() {
  if (scheduled) return;
  scheduled = true;
  whenIdle(async () => {
    scheduled = false;
    const left = [...entries.values()].filter(
      (entry) => entry.warm && !entry.loaded,
    );
    const next = left.find((entry) => entry.first) ?? left[0];
    if (!next) return;
    // A failed warm-up is left for the real first use to report.
    await next.module.load().catch(() => {});
    next.warm = false;
    scheduleWarm();
  });
}

/** `run` once the page is idle. */
export function whenIdle(run: () => void) {
  const idle = (
    globalThis as {
      requestIdleCallback?: (
        cb: () => void,
        options?: { timeout: number },
      ) => number;
    }
  ).requestIdleCallback;
  if (idle) idle(run, { timeout: IDLE_WAIT_MS });
  else afterFrame(run);
}

/** WebKit has no requestIdleCallback: the task after the next frame is
 *  drawn stands in, the frame's work done, the next not begun. */
function afterFrame(run: () => void) {
  requestAnimationFrame(() => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      run();
    };
    channel.port2.postMessage(null);
  });
}
