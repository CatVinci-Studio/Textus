// Development and test builds only: what each cache and kept state holds,
// as a table a benchmark reads (`window.__textusMemory()`, e2e/perf/
// memory-probe.ts). Each holder says how many entries it has and roughly
// how many characters of text they keep; the memory benchmarks put it
// beside the process's memory, so a climb can be traced to its holder. In
// a production build `holdsMemory` does nothing and the table is absent.

export interface HolderSize {
  entries: number;
  /** Characters of text kept (keys and values), where it can be counted. */
  chars?: number;
  /** Bytes kept, where the holder weighs them. */
  bytes?: number;
}

/** Each name's holders: one per cache, or one per editor for a holder
 *  each editor has, summed in the table. */
const holders = new Map<string, Set<() => HolderSize>>();

/** Lists `name` in the table; `size` is asked only when the table is read.
 *  Returns what takes it off (an owner that goes, as an editor). */
export function holdsMemory(name: string, size: () => HolderSize): () => void {
  if (!import.meta.env.DEV) return () => {};
  const sizes = holders.get(name) ?? new Set();
  holders.set(name, sizes.add(size));
  return () => {
    sizes.delete(size);
    if (!sizes.size) holders.delete(name);
  };
}

const sum = (a: HolderSize, b: HolderSize): HolderSize => {
  const total: HolderSize = { entries: a.entries + b.entries };
  if (a.chars !== undefined || b.chars !== undefined)
    total.chars = (a.chars ?? 0) + (b.chars ?? 0);
  if (a.bytes !== undefined || b.bytes !== undefined)
    total.bytes = (a.bytes ?? 0) + (b.bytes ?? 0);
  return total;
};

/** Text length of a value: strings counted, anything else not. */
const textOf = (value: unknown) =>
  typeof value === "string" ? value.length : 0;

/** A map's size: its entries, and the characters of its string keys and
 *  values (`chars` for other values). */
export function mapSize<K, V>(
  map: ReadonlyMap<K, V>,
  chars: (value: V) => number = textOf,
): HolderSize {
  let total = 0;
  for (const [key, value] of map) total += textOf(key) + chars(value);
  return { entries: map.size, chars: total };
}

/** The table, by holder name, read now. */
function memoryTable(): Record<string, HolderSize> {
  const table: Record<string, HolderSize> = {};
  for (const [name, sizes] of holders) {
    let total: HolderSize = { entries: 0 };
    for (const size of sizes) total = sum(total, size());
    table[name] = total;
  }
  return table;
}

export function installMemoryTable(): void {
  if (!import.meta.env.DEV) return;
  (window as unknown as { __textusMemory: typeof memoryTable }).__textusMemory =
    memoryTable;
}
