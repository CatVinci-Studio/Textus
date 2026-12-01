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
}

const holders = new Map<string, () => HolderSize>();

/** Lists `name` in the table; `size` is asked only when the table is read. */
export function holdsMemory(name: string, size: () => HolderSize): void {
  if (!import.meta.env.DEV) return;
  holders.set(name, size);
}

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
  for (const [name, size] of holders) table[name] = size();
  return table;
}

export function installMemoryTable(): void {
  if (!import.meta.env.DEV) return;
  (window as unknown as { __textusMemory: typeof memoryTable }).__textusMemory =
    memoryTable;
}
