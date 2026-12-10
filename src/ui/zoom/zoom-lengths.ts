/**
 * The document's zoom is its font size and column width (`--content-zoom`,
 * tab-zoom.ts), never CSS `zoom`: what a sheet sizes in em follows the
 * font, and what it sizes in rem or px is multiplied here. The app's own
 * document sheets at build time (vite.doc-zoom.ts), a theme or CSS the
 * user brings as it is shown (zoomSheet).
 */

/** A length that grows with the text: rem, and px from 3 up (hairlines
 *  stay crisp, as in vite.chrome-scale.ts). */
const LENGTH = /(^|[\s(,/+*:])(-?\d*\.?\d+)(rem|px)\b/g;
const TOLD = /--content-zoom\b/;

const grown = (text: string): string =>
  text.replace(LENGTH, (whole, before: string, n: string, unit) =>
    unit === "px" && (Math.abs(Number(n)) < 3 || Math.abs(Number(n)) >= 999)
      ? whole
      : `${before}calc(${n}${unit} * var(--content-zoom, 1))`,
  );

/** A selector that ends at the page's root, where no tab's zoom is known:
 *  the document multiplies what it inherits from there (content-base.css). */
const AT_ROOT =
  /^(?::root|html|body)(?:\[[^\]]*\]|[.#][\w-]+|:[\w-]+(?:\([^()]*\))?)*$/;

/** Blocks whose lengths are not the document's on screen. */
const NOT_ZOOMED =
  /^@(?:font-face|keyframes|-webkit-keyframes|page)\b|^@media\b[^{]*\bprint\b/;

type Block = "zoom" | "group" | "skip";

/** A selector inside the document, in CSS that may also style the window. */
export const IN_DOCUMENT = /#write\b|\.milkdown\b|\.ProseMirror\b/;

function blockOf(
  prelude: string,
  within: Block | undefined,
  only: RegExp | undefined,
): Block {
  if (within === "skip") return "skip";
  const head = prelude.trim();
  if (NOT_ZOOMED.test(head)) return "skip";
  if (head.startsWith("@")) return "group";
  if (only && !only.test(head)) return "skip";
  return head.split(",").every((part) => AT_ROOT.test(part.trim()))
    ? "skip"
    : "zoom";
}

/** Where what begins at `at` ends when lengths in it are not CSS's: a
 *  comment, a string, a `url(...)`. Null for anything else. */
function opaqueEnd(css: string, at: number): number | null {
  const c = css[at];
  if (c === "/" && css[at + 1] === "*") {
    const end = css.indexOf("*/", at + 2);
    return end < 0 ? css.length : end + 2;
  }
  if (c === '"' || c === "'") {
    let i = at + 1;
    while (i < css.length && css[i] !== c) i += css[i] === "\\" ? 2 : 1;
    return Math.min(css.length, i + 1);
  }
  if (css.startsWith("url(", at)) {
    const end = css.indexOf(")", at);
    return end < 0 ? css.length : end + 1;
  }
  return null;
}

/**
 * A stylesheet's text with the lengths of its document rules times the
 * zoom: a Typora theme's `#write h1 { margin-top: 24px }` grows with the
 * page as the app's own rules do. Rules on `:root`, `html` and `body`,
 * `@font-face`, keyframes and print are left as written; with `only`,
 * every rule whose selector doesn't match it too.
 */
export function zoomSheet(css: string, only?: RegExp): string {
  let out = "";
  // Text since the last `{`, `}` or `;`: a rule's prelude or a declaration.
  let piece = "";
  let plain = true;
  const blocks: Block[] = [];
  const flush = (zoomed: boolean) => {
    out += zoomed && plain && !TOLD.test(piece) ? grown(piece) : piece;
    piece = "";
    plain = true;
  };
  const zoomed = () => blocks[blocks.length - 1] === "zoom";
  for (let i = 0; i < css.length;) {
    const end = opaqueEnd(css, i);
    if (end !== null) {
      // What came before it in this declaration is still CSS's own.
      const before = piece;
      piece = "";
      out += zoomed() && !TOLD.test(before) ? grown(before) : before;
      out += css.slice(i, end);
      i = end;
      continue;
    }
    const c = css[i++];
    if (c === "{") {
      blocks.push(blockOf(piece, blocks[blocks.length - 1], only));
      piece += c;
      flush(false);
    } else if (c === "}") {
      flush(zoomed());
      blocks.pop();
      out += c;
    } else if (c === ";") {
      piece += c;
      flush(zoomed());
    } else piece += c;
  }
  return out + piece;
}
