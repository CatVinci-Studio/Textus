// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Presence,
  endExits,
  usePresenceProps,
  usePresenceState,
} from "./usePresence";
import { standIn } from "../../platform/utils/stand-in";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Panel({ label }: { label: string }) {
  const props = usePresenceProps<HTMLDivElement>();
  return (
    <div role="dialog" aria-label={label} {...props}>
      {usePresenceState()}
    </div>
  );
}

function Host({ open, label = "Panel" }: { open: boolean; label?: string }) {
  return <Presence show={open}>{open && <Panel label={label} />}</Presence>;
}

/** Gives the element a running exit, the way a closing stylesheet does
 *  (jsdom computes no CSS animations of its own). */
function withExit(finished: Promise<unknown>) {
  const animation = standIn<Animation>({
    playState: "running",
    effect: { getComputedTiming: () => ({ endTime: 120 }) },
    finished,
  });
  Object.defineProperty(HTMLElement.prototype, "getAnimations", {
    configurable: true,
    value(this: HTMLElement) {
      return this.dataset.state === "closing" ? [animation] : [];
    },
  });
  return () => {
    delete (HTMLElement.prototype as { getAnimations?: unknown }).getAnimations;
  };
}

/** Each element's entrance (opacity rising) while open and exit (falling)
 *  while closing, drawn into its style as a browser would, the entrance
 *  caught half way: a surface turned back mid-move. */
function withMoves() {
  const moves = new WeakMap<Element, { state: string; anim: Animation }>();
  const make = (el: HTMLElement, closing: boolean) => {
    let time = 0;
    const anim = {
      animationName: closing ? "motion-exit" : "motion-enter",
      playState: "running",
      finished: new Promise(() => {}),
      effect: {
        target: el,
        pseudoElement: null,
        getComputedTiming: () => ({ endTime: 120 }),
      },
      get currentTime() {
        return time;
      },
      set currentTime(t: number) {
        time = t;
        const p = Math.min(t / 120, 1);
        el.style.opacity = String(closing ? 1 - p : p);
      },
    };
    anim.currentTime = closing ? 0 : 60;
    return standIn<Animation>(anim);
  };
  Object.defineProperty(HTMLElement.prototype, "getAnimations", {
    configurable: true,
    value(this: HTMLElement) {
      if (this.getAttribute("role") !== "dialog") return [];
      const state = this.dataset.state ?? "open";
      const was = moves.get(this);
      if (was?.state === state) return [was.anim];
      const anim = make(this, state === "closing");
      moves.set(this, { state, anim });
      return [anim];
    },
  });
  return {
    of: (el: Element) => el.getAnimations()[0]!,
    restore: () => {
      delete (HTMLElement.prototype as { getAnimations?: unknown })
        .getAnimations;
    },
  };
}

describe("Presence", () => {
  it("mounts open and leaves at once when no exit runs", () => {
    const { rerender } = render(<Host open />);
    const panel = screen.getByRole("dialog");
    expect(panel).toHaveAttribute("data-state", "open");
    expect(panel).not.toHaveAttribute("inert");
    rerender(<Host open={false} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the last content, inert, while its exit plays", async () => {
    let end!: () => void;
    const restore = withExit(new Promise<void>((resolve) => (end = resolve)));
    try {
      const { rerender } = render(<Host open label="Rename" />);
      rerender(<Host open={false} label="Gone" />);
      // Still the content it closed with, marked for the stylesheet.
      const panel = screen.getByRole("dialog", { hidden: true });
      expect(panel).toHaveAttribute("aria-label", "Rename");
      expect(panel).toHaveAttribute("data-state", "closing");
      expect(panel).toHaveAttribute("inert");
      // Gone for assistive tech too: no dialog or status heard again.
      expect(panel).toHaveAttribute("aria-hidden", "true");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(panel).toHaveTextContent("closing");
      await act(async () => end());
      expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
    } finally {
      restore();
    }
  });

  it("leaves as the window is hidden when the exit never reports back, with no timer", () => {
    vi.useFakeTimers();
    const restore = withExit(new Promise(() => {}));
    let hidden = false;
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    });
    try {
      const { rerender } = render(<Host open />);
      rerender(<Host open={false} />);
      act(() => vi.advanceTimersByTime(60_000));
      expect(screen.getByRole("dialog", { hidden: true })).toBeInTheDocument();
      hidden = true;
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
      expect(screen.queryByRole("dialog", { hidden: true })).toBeNull();
    } finally {
      restore();
      delete (document as { hidden?: unknown }).hidden;
    }
  });

  it("reopening during the exit mounts a fresh copy, open", () => {
    const restore = withExit(new Promise(() => {}));
    try {
      const { rerender } = render(<Host open />);
      const first = screen.getByRole("dialog");
      rerender(<Host open={false} />);
      rerender(<Host open />);
      // As it mounted before exits existed: autoFocus and mount effects
      // run again, and the copy going out is gone at once.
      const again = screen.getByRole("dialog");
      expect(again).not.toBe(first);
      expect(first.isConnected).toBe(false);
      expect(again).toHaveAttribute("data-state", "open");
      expect(again).not.toHaveAttribute("inert");
    } finally {
      restore();
    }
  });

  it("ends at once the exits endExits names, and only those", () => {
    const restore = withExit(new Promise(() => {}));
    try {
      const { rerender } = render(
        <>
          <Host open label="Menu" />
          <Host open label="Dialog" />
        </>,
      );
      const menu = screen.getByRole("dialog", { name: "Menu" });
      menu.dataset.list = "";
      rerender(
        <>
          <Host open={false} label="Menu" />
          <Host open={false} label="Dialog" />
        </>,
      );
      act(() => endExits("[data-list]"));
      expect(menu.isConnected).toBe(false);
      // Closing, it has no accessible name to be found by: by its label.
      expect(
        document.querySelector('[role="dialog"][aria-label="Dialog"]'),
      ).toHaveAttribute("data-state", "closing");
    } finally {
      restore();
    }
  });
  it("closed half way in, its exit starts half way out, not from full", () => {
    const moves = withMoves();
    try {
      const { rerender } = render(<Host open />);
      const panel = screen.getByRole("dialog");
      // Half way in.
      moves.of(panel);
      rerender(<Host open={false} />);
      expect(panel).toHaveAttribute("data-state", "closing");
      expect(moves.of(panel).currentTime).toBeCloseTo(60, -1);
      expect(parseFloat(panel.style.opacity)).toBeCloseTo(0.5, 1);
    } finally {
      moves.restore();
    }
  });

  it("opened again during its exit, the new copy starts where the exit had got to", () => {
    const moves = withMoves();
    try {
      const { rerender } = render(<Host open />);
      const first = screen.getByRole("dialog");
      moves.of(first);
      rerender(<Host open={false} />);
      // The exit runs on to a quarter of the way out.
      moves.of(first).currentTime = 30;
      rerender(<Host open />);
      const again = screen.getByRole("dialog");
      expect(again).not.toBe(first);
      expect(parseFloat(again.style.opacity)).toBeCloseTo(0.75, 1);
    } finally {
      moves.restore();
    }
  });
});
