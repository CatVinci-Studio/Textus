import { holdsMemory } from "./memory-table";

/**
 * One owner for what something sets up and must take down: listeners,
 * observers, timers, frames, and anything with a dispose. A window, a tab,
 * an editor or a widget has one; what it set up goes when it is disposed,
 * the last first, so nothing has to remember its own pair of add and
 * remove. Disposed, it takes nothing more: what is added then is undone at
 * once, and a timer it started never fires.
 */
type Dispose = () => void;

export class Scope {
  /** In the order added: taken down from the last. Disposers, run once
   *  each - not listeners. */
  private readonly undo = new Set<Dispose>();
  private readonly controller = new AbortController();
  private readonly children = new Set<Scope>();

  constructor(readonly name: string) {
    live.set(name, (live.get(name) ?? 0) + 1);
  }

  /** Aborted as the scope is disposed: for listeners, fetches and IPC. */
  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get disposed(): boolean {
    return this.controller.signal.aborted;
  }

  /** `dispose` runs when the scope does (at once if it already has).
   *  Returns what runs it now, early, and only then. */
  add(dispose: () => void): () => void {
    if (this.disposed) {
      dispose();
      return () => {};
    }
    const once = () => {
      if (this.undo.delete(once)) dispose();
    };
    this.undo.add(once);
    return once;
  }

  listen<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    fn: (event: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void;
  listen<K extends keyof DocumentEventMap>(
    target: Document,
    type: K,
    fn: (event: DocumentEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void;
  listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    fn: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void;
  listen(
    target: EventTarget,
    type: string,
    fn: (event: Event) => void,
    options?: AddEventListenerOptions,
  ): void;
  listen(
    target: EventTarget,
    type: string,
    fn: (event: never) => void,
    options: AddEventListenerOptions = {},
  ): void {
    if (this.disposed) return;
    target.addEventListener(type, fn as EventListener, {
      ...options,
      signal: this.signal,
    });
  }

  /** An observer, disconnected with the scope. */
  observe<O extends { disconnect(): void }>(observer: O): O {
    this.add(() => observer.disconnect());
    return observer;
  }

  /** How many it will take down: one that keeps growing leaks. */
  get size(): number {
    return this.undo.size;
  }

  /** `fn` after `ms`, unless the scope goes first; returns the cancel. */
  timeout(fn: () => void, ms: number): () => void {
    if (this.disposed) return () => {};
    const id = setTimeout(() => {
      this.undo.delete(cancel);
      fn();
    }, ms);
    const cancel = this.add(() => clearTimeout(id));
    return cancel;
  }

  /** `fn` every `ms` while the scope lasts; returns the cancel. */
  interval(fn: () => void, ms: number): () => void {
    if (this.disposed) return () => {};
    const id = setInterval(fn, ms);
    return this.add(() => clearInterval(id));
  }

  /** `fn` at the next frame, unless the scope goes first. */
  frame(fn: (time: number) => void): () => void {
    if (this.disposed) return () => {};
    const id = requestAnimationFrame((time) => {
      this.undo.delete(cancel);
      fn(time);
    });
    const cancel = this.add(() => cancelAnimationFrame(id));
    return cancel;
  }

  /** A scope inside this one, disposed with it (or before it, alone). */
  child(name: string): Scope {
    const child = new Scope(name);
    if (this.disposed) {
      child.dispose();
      return child;
    }
    this.children.add(child);
    child.add(() => this.children.delete(child));
    return child;
  }

  /** Takes down what was set up, children first, then the last added
   *  first. Twice is once; one failing doesn't keep the rest. */
  dispose(): void {
    if (this.disposed) return;
    this.controller.abort();
    for (const child of [...this.children]) child.dispose();
    for (const dispose of [...this.undo].reverse()) {
      try {
        dispose();
      } catch (error) {
        console.error(`[scope] ${this.name}:`, error);
      }
    }
    const left = (live.get(this.name) ?? 1) - 1;
    if (left) live.set(this.name, left);
    else live.delete(this.name);
  }
}

// Live scopes by name: one that keeps climbing is something not disposed.
const live = new Map<string, number>();
holdsMemory("scopes", () => {
  let entries = 0;
  for (const count of live.values()) entries += count;
  return { entries };
});

/** Live scopes by name (tests, and the memory table). */
export const liveScopes = (): ReadonlyMap<string, number> => live;
