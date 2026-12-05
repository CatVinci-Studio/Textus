/**
 * The most a plugin's block in a document is drawn tall: its share of the
 * window, on screen, whatever the document's zoom. One number for all who
 * size by it - the page, told it in its own px (page-view.ts), the frame's
 * CSS, which never draws past it while a zoom waits for the page's answer
 * (plugin-code-blocks.css), and a live pinch, which draws the block in the
 * box it lands in (app/pinch-column.ts) - kept on the root as
 * `--code-block-max`.
 */

const MAX_CODE_BLOCK_HEIGHT = 1200;
const CODE_BLOCK_SHARE = 0.7;
const LIMIT_VAR = "--code-block-max";

export function codeBlockMax(): number {
  return Math.min(
    MAX_CODE_BLOCK_HEIGHT,
    Math.round(window.innerHeight * CODE_BLOCK_SHARE),
  );
}

let watched = false;

function tell(): void {
  const next = `${codeBlockMax()}px`;
  const root = document.documentElement;
  if (root.style.getPropertyValue(LIMIT_VAR) !== next)
    root.style.setProperty(LIMIT_VAR, next);
}

/** Keeps `--code-block-max` on the root, from the first block on. */
export function watchCodeBlockMax(): void {
  tell();
  if (watched) return;
  watched = true;
  window.addEventListener("resize", tell);
}

/** The limit as the root has it, in screen px; none before any block. */
export function codeBlockMaxTold(): number {
  const told = parseFloat(
    document.documentElement.style.getPropertyValue(LIMIT_VAR),
  );
  return told > 0 ? told : Infinity;
}
