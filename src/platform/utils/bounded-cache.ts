import { onMemoryIdle } from "./memory-idle";
import { onMemoryLevel } from "./memory-policy";
import { holdsMemory } from "./memory-table";
import type { Scope } from "./scope";

/** What a value of a cache weighs: strings by their characters (two bytes
 *  each), anything else at `other`. */
export const textBytes =
  (other = 64) =>
  (key: unknown, value: unknown): number =>
    (typeof key === "string" ? key.length * 2 : 8) +
    (typeof value === "string" ? value.length * 2 : other);

interface CacheOptions<K, V> {
  /** Its line in the memory table (`window.__textusMemory()`): the owner
   *  and what it keeps, "math: rendered formulas". */
  name: string;
  /** The most it keeps, in bytes as `weigh` counts them. */
  maxBytes: number;
  /** The most entries, whatever they weigh. */
  maxEntries?: number;
  /** Roughly the bytes an entry keeps. */
  weigh: (key: K, value: V) => number;
  /** Emptied when the window goes idle or memory gets short (the default),
   *  or kept until it no longer fits. */
  release?: "idle" | "never";
  /** What it belongs to, when not to the page (an editor's): it leaves
   *  the table and its hooks as that goes. */
  owner?: Scope;
}

/**
 * The one cache: the entries used longest ago let go first once it passes
 * its bytes (or entries), never emptied whole at a cap. Each lists itself in
 * the memory table by its name with what it weighs, and gives its entries
 * back when the window goes idle or the system is short of memory.
 */
export class BoundedCache<K, V> {
  private readonly map = new Map<K, { value: V; bytes: number }>();
  private weight = 0;

  constructor(private readonly options: CacheOptions<K, V>) {
    const hooks = [
      holdsMemory(options.name, () => ({
        entries: this.map.size,
        bytes: this.weight,
      })),
    ];
    if (options.release !== "never")
      hooks.push(
        onMemoryIdle(() => this.clear()),
        onMemoryLevel((_level, tighter) => {
          if (tighter) this.clear();
        }),
      );
    for (const hook of hooks) options.owner?.add(hook);
  }

  get size(): number {
    return this.map.size;
  }

  /** Roughly the bytes it keeps. */
  get bytes(): number {
    return this.weight;
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  /** The value, now the most recently used. */
  get(key: K): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  /** The value, without counting it as used. */
  peek(key: K): V | undefined {
    return this.map.get(key)?.value;
  }

  set(key: K, value: V): void {
    this.delete(key);
    const bytes = this.options.weigh(key, value);
    this.map.set(key, { value, bytes });
    this.weight += bytes;
    const most = this.options.maxEntries ?? Infinity;
    for (const [oldest, entry] of this.map) {
      if (this.weight <= this.options.maxBytes && this.map.size <= most) break;
      // The newest stays, whatever it weighs.
      if (oldest === key) break;
      this.map.delete(oldest);
      this.weight -= entry.bytes;
    }
  }

  delete(key: K): boolean {
    const entry = this.map.get(key);
    if (!entry) return false;
    this.map.delete(key);
    this.weight -= entry.bytes;
    return true;
  }

  clear(): void {
    this.map.clear();
    this.weight = 0;
  }

  /** The keys, used longest ago first. */
  keys(): IterableIterator<K> {
    return this.map.keys();
  }
}
