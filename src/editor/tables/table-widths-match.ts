import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { fnv1a } from "../../platform/utils/hash";

/**
 * A document's tables with dragged column widths, written down so the same
 * tables are known when it opens again: Markdown has no place for a width.
 * A table is known by its text, or, edited since, by a header row no other
 * table in the document has. One that could be another is left alone: no
 * widths rather than another table's.
 */
export interface SizedTable {
  /** Its header row's text, hashed; "" when that is blank. */
  header: string;
  /** All of its text, hashed. */
  text: string;
  /** Each column's px at 100% zoom; 0 for one never sized. */
  widths: number[];
  /** Which it was of the document's tables with this very text, and how
   *  many there were. */
  nth: number;
  of: number;
  /** No other table had its header. */
  only: boolean;
}

interface FoundTable {
  pos: number;
  node: ProseNode;
  header: string;
  text: string;
  columns: number;
}

const isTable = (node: ProseNode) => node.type.spec.tableRole === "table";
const hash = (text: string) => fnv1a(text).toString(36);
const rowText = (row: ProseNode) => {
  const cells: string[] = [];
  row.forEach((cell) => cells.push(cell.textContent.trim()));
  return cells;
};

/** `table`'s dragged widths by column; null when none was ever dragged. */
export function widthsOf(table: ProseNode): number[] | null {
  const widths: number[] = [];
  table.firstChild?.forEach((cell) => {
    const span = (cell.attrs.colspan as number) || 1;
    const own = cell.attrs.colwidth as number[] | null;
    for (let i = 0; i < span; i++) widths.push(own?.[i] || 0);
  });
  return widths.some(Boolean) ? widths : null;
}

function tablesIn(doc: ProseNode): FoundTable[] {
  const found: FoundTable[] = [];
  doc.descendants((node, pos) => {
    if (!isTable(node)) return !node.isTextblock;
    const rows: string[][] = [];
    node.forEach((row) => rows.push(rowText(row)));
    const header = rows[0] ?? [];
    found.push({
      pos,
      node,
      header: header.some(Boolean) ? hash(JSON.stringify(header)) : "",
      text: hash(JSON.stringify(rows)),
      columns: header.length,
    });
    return false;
  });
  return found;
}

/** Whether `doc` has a table with dragged widths: asked before its tables
 *  are read. */
function hasSized(doc: ProseNode): boolean {
  let sized = false;
  doc.descendants((node) => {
    if (sized || node.isTextblock) return false;
    if (!isTable(node)) return true;
    sized = widthsOf(node) !== null;
    return false;
  });
  return sized;
}

/** The tables of `doc` with dragged widths, to find again. */
export function sizedTables(doc: ProseNode): SizedTable[] {
  if (!hasSized(doc)) return [];
  const all = tablesIn(doc);
  return all.flatMap((table) => {
    const widths = widthsOf(table.node);
    if (!widths) return [];
    const twins = all.filter((t) => t.text === table.text);
    return {
      header: table.header,
      text: table.text,
      widths,
      nth: twins.indexOf(table),
      of: twins.length,
      only: all.filter((t) => t.header === table.header).length === 1,
    };
  });
}

/** Which of `tables` is `kept`; undefined when that isn't certain. */
function find(
  kept: SizedTable,
  tables: readonly FoundTable[],
): FoundTable | undefined {
  const alike = tables.filter((t) => t.columns === kept.widths.length);
  const same = alike.filter((t) => t.text === kept.text);
  if (same.length) return same.length === kept.of ? same[kept.nth] : undefined;
  if (!kept.only || !kept.header) return undefined;
  const headed = tables.filter((t) => t.header === kept.header);
  return headed.length === 1 && alike.includes(headed[0]!)
    ? headed[0]
    : undefined;
}

/** Each cell of `doc` to be given widths, for the tables of `kept` found in
 *  it that have none of their own. */
export function cellsToSize(
  doc: ProseNode,
  kept: readonly SizedTable[],
): { pos: number; attrs: Record<string, unknown> }[] {
  if (!kept.length) return [];
  const tables = tablesIn(doc);
  const cells: { pos: number; attrs: Record<string, unknown> }[] = [];
  for (const entry of kept) {
    const table = find(entry, tables);
    if (!table || widthsOf(table.node)) continue;
    table.node.forEach((row, rowAt) =>
      row.forEach((cell, cellAt, column) => {
        const width = entry.widths[column];
        if (width)
          cells.push({
            pos: table.pos + 1 + rowAt + 1 + cellAt,
            attrs: { ...cell.attrs, colwidth: [width] },
          });
      }),
    );
  }
  return cells;
}
