import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { animate } from "./motion";

/** Room kept round the box for its shadow while it is clipped. */
const SHADOW = 32;

/** A box `by` px taller than it shows, its foot cut off with its rounded
 *  corners (`radius`), its shadow kept on the other sides. */
const cut = (by: number, radius: string) =>
  `inset(${-SHADOW}px ${-SHADOW}px ${by}px ${-SHADOW}px round 0 0 ${radius} ${radius})`;

/** The bottom inset of an `inset()` clip, however the engine shortens it
 *  (one to four lengths before `round`); null for none. */
export function footOf(clip: string): number | null {
  const inside = /inset\(([^)]*)\)/.exec(clip)?.[1];
  if (!inside) return null;
  const sides = inside.split(" round ")[0]!.trim().split(/\s+/).map(parseFloat);
  const foot = sides[2] ?? sides[0];
  return foot === undefined || Number.isNaN(foot) ? null : foot;
}

/**
 * A floating box growing a part at its foot (the find bar's replace row):
 * laid out at its new height at once, it is shown growing down to it by a
 * clip, and folding shrinks it back up the same way before the part goes.
 * Returns whether the part is laid out: true from opening until a fold has
 * played. Only the clip moves; at rest the box has none.
 */
export function useClipReveal(
  box: RefObject<HTMLElement | null>,
  open: boolean,
): boolean {
  const [laid, setLaid] = useState(open);
  const shut = useRef<number | null>(null);
  const running = useRef<Animation | null>(null);
  if (open && !laid) setLaid(true);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const radius = getComputedStyle(el).borderBottomRightRadius || "0px";
    // Where a fold or an opening under way has the foot now.
    const shown = () => {
      const r = running.current;
      return r && r.playState === "running"
        ? footOf(getComputedStyle(el).clipPath)
        : null;
    };
    const from = shown();
    running.current?.cancel();
    running.current = null;
    if (open) {
      const by = el.offsetHeight - (shut.current ?? el.offsetHeight);
      const start = from ?? by;
      if (start <= 0) return;
      running.current = animate(
        el,
        [{ clipPath: cut(start, radius) }, { clipPath: cut(-SHADOW, radius) }],
        {
          duration: "--dur-base",
          easing: "--ease-out",
        },
      );
      return;
    }
    if (!laid) {
      shut.current = el.offsetHeight;
      return;
    }
    const by = el.offsetHeight - (shut.current ?? el.offsetHeight);
    const start = from ?? -SHADOW;
    const run = animate(
      el,
      [{ clipPath: cut(start, radius) }, { clipPath: cut(by, radius) }],
      {
        duration: "--dur-fast",
        easing: "--ease-in",
        fill: "forwards",
      },
    );
    running.current = run;
    if (!run) {
      setLaid(false);
      return;
    }
    // Its clip comes off as the part goes, in the same commit.
    void run.finished.then(
      () => setLaid(false),
      () => {},
    );
  }, [box, open, laid]);

  return laid;
}
