import { Component, type ReactNode, type RefObject } from "react";
import { rectsPerCssPx } from "../zoom/zoomed-rects";
import { removeWhenGone } from "./exit";
import { copyOf, GHOST } from "./copy";
import {
  animate,
  length,
  motionAllowed,
  type DurationToken,
  type EasingToken,
} from "./motion";

/**
 * FLIP: moved list items slide from their old place to their new one on
 * transforms alone. `measure` in the event handler causing the change, then
 * `play` in a layout effect after React commits.
 */

/** An element's place on screen, and how opaque it was drawn there when
 *  that was asked for. */
type Measured = DOMRect & { opacity?: number };
type Snapshot = Map<Element, Measured>;

/** Every slide's id: the one way an element is moved off its place and
 *  eased back to it (play's, glideFrom's). */
const SLIDE_ID = "slide";

/** The offset each element's latest slide started from, so a move made
 *  mid-slide carries on from where it had got to. */
const slides = new WeakMap<Element, { dx: number; dy: number }>();

type SlideOptions = Timing & {
  /** On `translate`, leaving the element's own `transform` alone. */
  onTranslate?: boolean;
  /** More to animate along (a fixed background kept to the window). */
  along?: [Keyframe, Keyframe];
};

/**
 * Moves `el` from `dx`, `dy` (in its own px) off where it is laid out back
 * to it, eased: the one way motion moves an element. A slide still
 * running on it is stopped first; `carry` adds where it had got to (a
 * caller that measured the page with it drawn mid-way needs none).
 */
export function slide(
  el: Element,
  dx: number,
  dy: number,
  {
    duration = "--dur-base",
    easing = "--ease-out",
    onTranslate = false,
    along,
    carry = false,
  }: SlideOptions & { carry?: boolean } = {},
): Animation | null {
  const last = slides.get(el);
  for (const running of el.getAnimations?.() ?? []) {
    if (running.id !== SLIDE_ID) continue;
    if (carry && last && running.playState === "running") {
      const left = 1 - (running.effect?.getComputedTiming().progress ?? 1);
      dx += last.dx * left;
      dy += last.dy * left;
    }
    running.cancel();
  }
  slides.delete(el);
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return null;
  const from = onTranslate
    ? { translate: `${dx}px ${dy}px` }
    : { transform: `translate(${dx}px, ${dy}px)` };
  const to = onTranslate ? { translate: "0px 0px" } : { transform: "none" };
  const run = animate(
    el,
    [
      { ...from, ...along?.[0] },
      { ...to, ...along?.[1] },
    ],
    { duration, easing, id: SLIDE_ID },
  );
  if (run) slides.set(el, { dx, dy });
  return run;
}

/** How far `el` is drawn off its laid-out place by a slide still running,
 *  in its own px: none once it has landed. */
export function slideLeft(el: Element): { dx: number; dy: number } {
  const last = slides.get(el);
  if (!last) return { dx: 0, dy: 0 };
  const running = el
    .getAnimations?.()
    .find((a) => a.id === SLIDE_ID && a.playState === "running");
  if (!running) return { dx: 0, dy: 0 };
  const left = 1 - (running.effect?.getComputedTiming().progress ?? 1);
  return { dx: last.dx * left, dy: last.dy * left };
}

/** Where each element is on screen now, any slide in flight included -
 *  so a second change mid-slide continues from where things are. With
 *  `fadesIn`, where copies of the ones taken away will fade out: how far
 *  each had faded in by then, inside it (`play`'s departIn). */
export function measure(
  elements: Iterable<Element>,
  fadesIn?: Element | null,
): Snapshot {
  const rects: Snapshot = new Map();
  for (const el of elements) {
    const rect: Measured = el.getBoundingClientRect();
    if (fadesIn) rect.opacity = opacityIn(el, fadesIn);
    rects.set(el, rect);
  }
  return rects;
}

/** How opaque `el` is drawn, its own opacity and its boxes' up to `layer`:
 *  rows a folder opened a moment ago are still fading in. */
function opacityIn(el: Element, layer: Element): number {
  let opacity = 1;
  for (let at: Element | null = el; at && at !== layer; at = at.parentElement)
    opacity *= parseFloat(getComputedStyle(at).opacity) || 0;
  return Number.isFinite(opacity) ? opacity : 1;
}

/** The slides `play` started on `elements` stopped: each drawn at once
 *  where it is laid out. */
export function stopFlips(elements: Iterable<Element>): void {
  for (const el of elements)
    for (const running of el.getAnimations?.() ?? [])
      if (running.id === SLIDE_ID) running.cancel();
}

type Timing = { duration?: DurationToken | number; easing?: EasingToken };

/** Slides every element of `before` that moved from its old place to its new
 *  one. */
export function play(
  before: Snapshot,
  {
    duration = "--dur-settle",
    easing = "--ease-settle",
    prepare,
    onTranslate = false,
    arrived,
    departIn,
  }: Timing & {
    /** Lays out what follows the change (measured lengths set as styles)
     *  before the new places are read: settled later, it jumped. */
    prepare?: () => void;
    /** Slides on `translate`, leaving the place an item rests at on its
     *  own `transform` (one making room for a dragged one) alone. */
    onTranslate?: boolean;
    /** Looked up after the change: those not on screen before it (rows a
     *  folder opened) come in just under where they show, as the rest make
     *  room - shown at once, they popped in while their neighbours slid. */
    arrived?: () => Iterable<Element>;
    /** Where copies of what the change took away or hid (rows a folder
     *  folded) fade out where they stood, under what glides over them. */
    departIn?: Element | null;
  } = {},
): void {
  if (!motionAllowed()) return;
  if (departIn)
    for (const [el, was] of before)
      if (!unplaced(was) && !drawn(el)) fadeOutCopy(el, was, departIn);
  const targets = [...before.keys()].filter((el) => el.isConnected);
  // Slides still running were measured into `before`; they must not count
  // again in the new positions.
  stopFlips(targets);
  prepare?.();
  if (arrived) {
    const came = new Set<Element>();
    for (const el of arrived()) {
      if (el.classList.contains(GHOST)) continue;
      const was = before.get(el);
      if (!was || unplaced(was)) came.add(el);
    }
    // One inside another that came comes with it: faded twice, it would lag.
    for (const el of came) {
      let up = el.parentElement;
      while (up && !came.has(up)) up = up.parentElement;
      if (!up) discloseIn(el);
    }
  }
  const moves: { el: Element; dx: number; dy: number }[] = [];
  for (const el of targets) {
    const was = before.get(el)!;
    const now = el.getBoundingClientRect();
    // Not drawn before or after (a folded section): it has no place to
    // slide from or to - it arrives, or is gone.
    if (unplaced(was) || unplaced(now)) continue;
    const dx = was.left - now.left;
    const dy = was.top - now.top;
    if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) moves.push({ el, dx, dy });
  }
  // One inside another that slides too moves with it: only its own share
  // is its to play, or it would travel twice.
  const shift = new Map(moves.map((m) => [m.el, m]));
  const own = moves.map((move) => {
    for (let up = move.el.parentElement; up; up = up.parentElement) {
      const outer = shift.get(up);
      if (outer)
        return { ...move, dx: move.dx - outer.dx, dy: move.dy - outer.dy };
    }
    return move;
  });
  for (const { el, dx, dy } of own) {
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    // Measured on screen; moved in its own units, which a zoom it is drawn
    // at (the document's) scales.
    const k = rectsPerCssPx(el);
    // Drawn off its place by its own slide and its boxes' together.
    const off = shift.get(el)!;
    const fill = fixedFill(el, off.dx, off.dy, k);
    const run = slide(el, dx / k, dy / k, {
      duration,
      easing,
      onTranslate,
      along: fill ?? undefined,
    });
    if (run && fill) markGliding(el, run);
  }
}

/** On an element with a `fixed` background (the frame's gradient) while a
 *  slide moves it: on a transformed element fixed is drawn as scroll, the
 *  whole gradient squeezed into its box. Its styles size the background to
 *  the window instead, and the slide places it against the window's corner
 *  as the element moves (fixedFill). */
const GLIDING = "data-gliding";
const glides = new WeakMap<Element, Animation>();

/** The background positions that keep `el`'s fixed background where the
 *  window has it, as it slides from `dx`, `dy` (on screen) off its place to
 *  it; none for an element without one. */
function fixedFill(
  el: Element,
  dx: number,
  dy: number,
  k: number,
): [Keyframe, Keyframe] | null {
  if (!getComputedStyle(el).backgroundAttachment.includes("fixed")) return null;
  const at = el.getBoundingClientRect();
  const corner = (x: number, y: number) => ({
    backgroundPosition: `${-x / k}px ${-y / k}px`,
  });
  return [corner(at.left + dx, at.top + dy), corner(at.left, at.top)];
}

function markGliding(el: Element, run: Animation): void {
  el.setAttribute(GLIDING, "");
  glides.set(el, run);
  // A slide cancelled by the next one ends after that one began: only the
  // element's latest slide takes the mark away.
  const done = () => {
    if (glides.get(el) !== run) return;
    glides.delete(el);
    el.removeAttribute(GLIDING);
  };
  run.finished.then(done, done);
}

const unplaced = (box: DOMRect) => box.width === 0 && box.height === 0;

/** Drawn on the page: in it, and not hidden - a closed <details> may lay
 *  its body out unseen, at the place it will have open. */
export function drawn(el: Element): boolean {
  if (!el.isConnected) return false;
  return typeof el.checkVisibility === "function"
    ? el.checkVisibility()
    : !unplaced(el.getBoundingClientRect());
}

/** What makes an element one of its list's own: its copy has none of it. */
const OWN = ["role", "tabindex", "data-path", "data-flip-id"];

/** A copy of `el`, taken away or hidden, fading out over `--dur-instant`
 *  where it stood (`was`), first in `layer`: what glides is drawn over it. */
function fadeOutCopy(el: Element, was: Measured, layer: Element): void {
  // Its rows' too: a folder's box holds its row.
  const copy = copyOf(el as HTMLElement, { strip: OWN });
  Object.assign(copy.style, {
    position: "absolute",
    margin: "0",
    boxSizing: "border-box",
    width: `${was.width}px`,
    height: `${was.height}px`,
    // Its own stacking (a sticky folder row's) would lift it over them.
    zIndex: "auto",
  });
  layer.insertBefore(copy, layer.firstChild);
  placeAt(copy, was);
  // From where the row's own fade in had got to: folded just after it
  // opened, from 1 it flashed back before it faded.
  const run = animate(copy, [{ opacity: was.opacity ?? 1 }, { opacity: 0 }], {
    duration: "--dur-instant",
    easing: "--ease-in",
    fill: "forwards",
  });
  if (!run) copy.remove();
  else
    void run.finished.then(
      () => copy.remove(),
      () => copy.remove(),
    );
}

/** Puts `copy`, absolutely placed and in the page, where `was` is on
 *  screen: measured against the box that holds it as that box is after the
 *  change, which may have moved or shrunk (a stack held to the window's
 *  foot), and as it scrolls. */
function placeAt(copy: HTMLElement, was: DOMRect): void {
  const box = (copy.offsetParent as HTMLElement | null) ?? document.body;
  const at = box.getBoundingClientRect();
  copy.style.left = `${was.left - at.left - box.clientLeft + box.scrollLeft}px`;
  copy.style.top = `${was.top - at.top - box.clientTop + box.scrollTop}px`;
}

/** Something disclosed under what opened it: it settles down a short way
 *  into place as it fades in (motion-disclose-in), its room taken at once. */
function discloseIn(el: Element): void {
  const d = length("--motion-distance-sm");
  animate(
    el,
    [
      { opacity: 0, transform: `translateY(${-d}px)` },
      { opacity: 1, transform: "none" },
    ],
    { duration: "--dur-base", easing: "--ease-out" },
  );
}

/** What a removed element looked like and where it sat, taken before the
 *  commit that removes it. */
interface Ghost {
  node: HTMLElement;
  /** Where it was on screen. */
  was: DOMRect;
  width: number;
  height: number;
}

/** A copy of `el` and its place on screen, for an exit played after React
 *  has removed the original. Not its place in its offset parent: that
 *  parent may move as the original goes (the notes' stack, held to the
 *  window's foot, shrinks down to it), and the copy landed that much off. */
function captureGhost(el: HTMLElement): Ghost {
  // Not one of the list's own items: later measurements must not see it.
  // Its exit is its class's to play: no ghost's stillness.
  const node = copyOf(el, { strip: ["data-flip-id"], plain: true });
  return {
    node,
    was: el.getBoundingClientRect(),
    width: el.offsetWidth,
    height: el.offsetHeight,
  };
}

/** Puts a captured copy back where its original was, out of the layout, until
 *  `className`'s animation ends. `parent` must be positioned; `under` puts
 *  the copy beneath the survivors. */
function releaseGhost(
  ghost: Ghost,
  parent: HTMLElement,
  className: string,
  under = true,
): void {
  const { node } = ghost;
  node.classList.add(className);
  node.inert = true;
  Object.assign(node.style, {
    position: "absolute",
    width: `${ghost.width}px`,
    height: `${ghost.height}px`,
    margin: "0",
    pointerEvents: "none",
  });
  parent.insertBefore(node, under ? parent.firstChild : null);
  placeAt(node, ghost.was);
  removeWhenGone(node);
}

/** measure, `mutate` (a synchronous DOM change), play. */
export function flip(
  elements: Iterable<Element>,
  mutate: () => void,
  options?: Parameters<typeof play>[1],
): void {
  const before = measure(elements);
  mutate();
  play(before, options);
}

/**
 * The same, for a change with no event handler to measure in: every commit
 * in which `watch` changes is measured before and played after. A class,
 * because getSnapshotBeforeUpdate is the one hook that runs before the DOM changes.
 */
export class FlipOnChange extends Component<{
  watch: unknown;
  /** The elements to slide, looked up at measuring time. */
  targets: () => Iterable<Element>;
  duration?: DurationToken | number;
  easing?: EasingToken;
  /** True where the change is not to slide (it follows the pointer
   *  itself, it is too long to): read as the change commits, with the
   *  `watch` it changes from. */
  still?: (from: unknown) => boolean;
  /** New targets after the change come in (play's `arrived`). */
  enters?: boolean;
  /** Where targets the change took away fade out (play's `departIn`). */
  departIn?: () => Element | null;
}> {
  getSnapshotBeforeUpdate(previous: { watch: unknown }): Snapshot | null {
    if (
      Object.is(previous.watch, this.props.watch) ||
      !motionAllowed() ||
      this.props.still?.(previous.watch)
    )
      return null;
    return measure(this.props.targets(), this.props.departIn?.());
  }

  componentDidUpdate(_: unknown, __: unknown, before: Snapshot | null) {
    if (!before) return;
    // After the commit's other layout effects (a parent's may be what moves the
    // layout), but before the frame is painted.
    const { duration, easing, enters, targets } = this.props;
    const arrived = enters ? targets : undefined;
    const departIn = this.props.departIn?.();
    queueMicrotask(() => play(before, { duration, easing, arrived, departIn }));
  }

  render(): ReactNode {
    return null;
  }
}

/**
 * The motion of a keyed list across a commit that changes its items or
 * order: `data-flip-id` items glide to their new places, a removed one plays
 * `ghostClass`'s exit as a copy, and a new one animates by its own stylesheet.
 */
export class ListMotion extends Component<{
  ids: string[];
  container: RefObject<HTMLElement | null>;
  ghostClass: string;
  ghostsUnder?: boolean;
}> {
  getSnapshotBeforeUpdate(previous: { ids: string[] }) {
    const { ids } = this.props;
    const container = this.props.container.current;
    const same =
      previous.ids.length === ids.length &&
      previous.ids.every((id, i) => id === ids[i]);
    if (!container || same || !motionAllowed()) return null;
    const items = container.querySelectorAll<HTMLElement>("[data-flip-id]");
    const ghosts: Ghost[] = [];
    for (const item of items) {
      const id = item.dataset.flipId!;
      if (previous.ids.includes(id) && !ids.includes(id))
        ghosts.push(captureGhost(item));
    }
    return { rects: measure(items), ghosts };
  }

  componentDidUpdate(
    _: unknown,
    __: unknown,
    snapshot: { rects: Snapshot; ghosts: Ghost[] } | null,
  ) {
    const container = this.props.container.current;
    if (!snapshot || !container) return;
    play(snapshot.rects);
    for (const ghost of snapshot.ghosts)
      releaseGhost(
        ghost,
        container,
        this.props.ghostClass,
        this.props.ghostsUnder ?? true,
      );
  }

  render(): ReactNode {
    return null;
  }
}
