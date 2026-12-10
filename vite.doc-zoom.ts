import type { AtRule, Node, Plugin } from "postcss";

/**
 * The document's zoom is its font size and column width (`--content-zoom`,
 * src/ui/zoom/tab-zoom.ts): never CSS `zoom`, so every box is laid out at
 * the size it is drawn. What the document's own sheets size in em follows
 * the font; what they size in rem or px is multiplied here, at build time,
 * so nothing in the document stays behind.
 */

/** The sheets of the document's content. */
const ZOOMED = [
  /\/ui\/theme\/content-[^/]+\.css$/,
  /\/editor\/(milkdown-theme|editor-[a-z-]+)\.css$/,
  /\/editor\/embeds\/note-embed\.css$/,
];

/** A length that grows with the text: rem, and px from 3 up (hairlines
 *  stay crisp, as in vite.chrome-scale.ts). The same rule as a theme the
 *  user brings gets as it is shown (src/ui/zoom/zoom-lengths.ts). */
const LENGTH = /(^|[\s(,/+*])(-?\d*\.?\d+)(rem|px)\b/g;
const TOLD = /--content-zoom\b/;

/** `value` with each rem or px length times the document's zoom; one that
 *  already reads the zoom is left as written. */
export function zoomLengths(value: string): string {
  if (TOLD.test(value)) return value;
  return value.replace(LENGTH, (whole, before: string, n: string, unit) =>
    unit === "px" && (Math.abs(Number(n)) < 3 || Math.abs(Number(n)) >= 999)
      ? whole
      : `${before}calc(${n}${unit} * var(--content-zoom, 1))`,
  );
}

export function isZoomedSheet(file: string | undefined): boolean {
  const path = (file ?? "").replace(/\\/g, "/");
  return ZOOMED.some((re) => re.test(path));
}

export function docZoom(): Plugin {
  return {
    postcssPlugin: "doc-zoom",
    Once(root) {
      root.walkDecls((decl) => {
        const file = decl.source?.input.file ?? root.source?.input.file;
        if (!isZoomedSheet(file)) return;
        // Paper is not zoomed.
        for (let at: Node | undefined = decl.parent; at; at = at.parent)
          if (at.type === "atrule" && /\bprint\b/.test((at as AtRule).params))
            return;
        // A custom property on the root is worked out there, where no
        // tab's zoom is known: whoever reads it multiplies.
        const rule = decl.parent;
        if (
          decl.prop.startsWith("--") &&
          rule?.type === "rule" &&
          /^(:root|html)\b[^ >]*$/.test(rule.selector)
        )
          return;
        decl.value = zoomLengths(decl.value);
      });
    },
  };
}
