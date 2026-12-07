/**
 * Whether the document's column is a size container. It no longer is by
 * default: in WebKit a container whose width changes restyles everything
 * inside it, and the app's own type now follows the column without one
 * (editor/column-type.ts). A stylesheet that measures by the
 * column - an imported theme or the user's CSS with `cqi` or `@container`,
 * such as a built-in theme saved from the Theme Workshop - gets it back,
 * and draws as it always did.
 */

const MEASURES_BY_CONTAINER = /@container|\d(?:cq(?:w|h|i|b|min|max))\b/i;

/** Which stylesheets ask for it: "theme", "custom". */
const askedBy = new Set<string>();

/** `css` (null: none) as the stylesheet `source` now holds. */
export function columnContainerFor(source: string, css: string | null): void {
  if (css && MEASURES_BY_CONTAINER.test(css)) askedBy.add(source);
  else askedBy.delete(source);
  document.documentElement.toggleAttribute(
    "data-column-container",
    askedBy.size > 0,
  );
}
