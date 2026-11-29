/**
 * Where a task's box is (it hangs in the list's margin, drawn by
 * editor-lists-tables.css from --task-box and --task-gap) and what a press
 * there reaches: from the words' start back to the block handle, a line
 * high; a finger's a 44 pt square, the handle stepping further out.
 */

import { scaledPx } from "../../engine/tokens/chrome-scale";
import { GAP as HANDLE_GAP } from "../blocks/block-handle-place";

/** A fingertip's target, on a touch screen. */
const TOUCH_TARGET = 44;

const coarse = () => matchMedia("(pointer: coarse)").matches;

/** The box's size and its gap to the words, in pixels, of task `li`. */
function boxOf(li: HTMLElement) {
  const style = getComputedStyle(li);
  const em = parseFloat(style.fontSize) || 16;
  const read = (name: string, fallback: number) => {
    const value = style.getPropertyValue(name).trim();
    return value.endsWith("em")
      ? parseFloat(value) * em
      : parseFloat(value) || fallback * em;
  };
  return { size: read("--task-box", 0.95), gap: read("--task-gap", 0.4), em };
}

/** How far left of task `li`'s words a press still reaches its box: where
 *  the block handle stands clear of it. */
export function taskBoxReach(li: HTMLElement): number {
  const { size, gap } = boxOf(li);
  return Math.max(
    size + gap + scaledPx(HANDLE_GAP),
    coarse() ? TOUCH_TARGET : 0,
  );
}

/** The task whose box a press at (`x`, `y`) is on, of the list `target`
 *  is in (or beside, a finger's reach out of it); the nearest of two. */
export function taskAt(
  target: Element,
  x: number,
  y: number,
): HTMLElement | null {
  const list =
    target.closest("ul, ol") ??
    document.elementFromPoint(x + TOUCH_TARGET, y)?.closest("ul, ol");
  if (!list) return null;
  const tall = coarse() ? TOUCH_TARGET : 0;
  let best: { li: HTMLElement; d: number } | null = null;
  for (const li of list.querySelectorAll<HTMLElement>(
    ':scope > li[data-item-type="task"]',
  )) {
    const rect = li.getBoundingClientRect();
    const { size, gap, em } = boxOf(li);
    const words = rect.left;
    // The box's middle: on the first line, as the stylesheet draws it.
    const cy = rect.top + 0.4 * em + size / 2;
    const half =
      Math.max(tall, parseFloat(getComputedStyle(li).lineHeight) || 1.6 * em) /
      2;
    if (x >= words || x < words - taskBoxReach(li)) continue;
    if (Math.abs(y - cy) > half) continue;
    const d = Math.hypot(x - (words - gap - size / 2), y - cy);
    if (!best || d < best.d) best = { li, d };
  }
  return best?.li ?? null;
}
