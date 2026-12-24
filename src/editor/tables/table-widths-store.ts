import { getUiState, updateUiState } from "../../platform/storage/ui-state";
import type { SizedTable } from "./table-widths-match";

/** Documents whose table widths are remembered; the least recently changed
 *  go first. */
const DOCUMENTS = 200;

type Stored = Record<string, SizedTable[]>;

/** As this window last wrote them: newer than its copy of the store, which
 *  a write reaches only once Rust has answered. */
const local = new Map<string, SizedTable[]>();

const count = (n: unknown): n is number =>
  Number.isInteger(n) && Number(n) >= 0;

function isSized(value: unknown): value is SizedTable {
  if (typeof value !== "object" || value === null) return false;
  const { header, text, widths, nth, of, only } = value as SizedTable;
  return (
    typeof header === "string" &&
    typeof text === "string" &&
    Array.isArray(widths) &&
    widths.every(count) &&
    count(nth) &&
    count(of) &&
    typeof only === "boolean"
  );
}

/** What is stored, untrusted: what is valid of it. */
function valid(stored: unknown): Stored {
  if (typeof stored !== "object" || stored === null) return {};
  return Object.fromEntries(
    Object.entries(stored).flatMap(([path, tables]) => {
      // Its fields in one order, however they came back: compared as text.
      const sized = Array.isArray(tables)
        ? tables
            .filter(isSized)
            .map(({ header, text, widths, nth, of, only }) => ({
              header,
              text,
              widths,
              nth,
              of,
              only,
            }))
        : [];
      return sized.length ? [[path, sized]] : [];
    }),
  );
}

/** The sized tables of the document at `path`, as they were left. */
export function keptTableWidths(path: string): SizedTable[] {
  return local.get(path) ?? valid(getUiState("tableWidths"))[path] ?? [];
}

/** Remembers `tables` for the document at `path`; none forgets it. */
export function keepTableWidths(path: string, tables: SizedTable[]): void {
  local.set(path, tables);
  updateUiState("tableWidths", (live) => {
    const entries = Object.entries(valid(live)).filter(([p]) => p !== path);
    if (tables.length) entries.push([path, tables]);
    return Object.fromEntries(entries.slice(-DOCUMENTS));
  });
}

/** Where `path` is once `from` (it, or a folder it is in) became `to`. */
function movedTo(path: string, from: string, to: string): string {
  const under =
    path === from || ["/", "\\"].some((sep) => path.startsWith(from + sep));
  return under ? to + path.slice(from.length) : path;
}

/** The document at `from`, or every document in that folder, is at `to`
 *  now: its widths go with it. */
export function moveTableWidths(from: string, to: string): void {
  for (const [path, tables] of [...local]) {
    const moved = movedTo(path, from, to);
    if (moved === path) continue;
    local.delete(path);
    local.set(moved, tables);
  }
  updateUiState("tableWidths", (live) =>
    Object.fromEntries(
      Object.entries(valid(live)).map(([path, tables]) => [
        movedTo(path, from, to),
        tables,
      ]),
    ),
  );
}

/** Forgets this window's own copy, for tests that open "another" window. */
export function resetTableWidthsForTests(): void {
  local.clear();
}
