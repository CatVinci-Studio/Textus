const PX = /^(\d+(?:\.\d+)?)px$/;
const zoomed = (value: string) =>
  value.replace(PX, "calc($1px * var(--content-zoom, 1))");

/** A column's dragged width is kept as its px at 100%: written into the
 *  table, it grows with the document's zoom as the text in it does. Run
 *  after prosemirror-tables' updateColumnsOnResize, which writes plain px. */
export function widthsFollowZoom(
  colgroup: HTMLTableColElement,
  table: HTMLTableElement,
): void {
  for (const col of colgroup.children as HTMLCollectionOf<HTMLElement>)
    col.style.width = zoomed(col.style.width);
  table.style.width = zoomed(table.style.width);
  table.style.minWidth = zoomed(table.style.minWidth);
}
