/**
 * The reader's own inputs that move or aim a page, counted: what ends a
 * guard against the engine's scroll (scroll-owner.ts) and a glide. Heard
 * in the capture phase on the window, before any handler of the same
 * event starts something that waits for the next one.
 */
const KINDS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

let count = 0;
let listening = false;

const heard = () => {
  count++;
};

/** How many inputs the reader has made so far. */
export function userInputs(): number {
  if (!listening && typeof window !== "undefined") {
    listening = true;
    for (const kind of KINDS)
      window.addEventListener(kind, heard, { capture: true, passive: true });
  }
  return count;
}
