import { duration, motionAllowed, type DurationToken } from "../motion/motion";
import { tween } from "../motion/tween";
import { userInputs } from "./user-input";

/**
 * A scroller moved to a position in one eased stroke of fixed length,
 * however far, unlike native smooth scroll; the reader's next input hands
 * the scroll back. Written through the owner's `write` (scroll-owner.ts).
 */
const gliding = new WeakMap<Element, () => void>();

export function stopGlide(el: Element): void {
  gliding.get(el)?.();
}

export function glide(
  el: HTMLElement,
  to: number,
  write: (top: number) => void,
  done: () => void,
  token: DurationToken,
): void {
  stopGlide(el);
  const from = el.scrollTop;
  if (!motionAllowed() || Math.abs(to - from) < 2) {
    write(to);
    done();
    return;
  }
  const input = userInputs();
  const stop = () => {
    cancel();
    gliding.delete(el);
  };
  const cancel = tween(
    duration(token),
    (t) => 1 - Math.pow(1 - t, 4),
    (p) => {
      if (userInputs() !== input) {
        stop();
        done();
        return;
      }
      write(from + (to - from) * p);
      if (p >= 1) {
        stop();
        done();
      }
    },
  );
  gliding.set(el, stop);
}
