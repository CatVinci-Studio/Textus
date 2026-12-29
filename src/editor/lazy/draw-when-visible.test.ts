// @vitest-environment jsdom
import { ownerOf, ownScroller } from "../../ui/scroll/scroll-owner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  drawEverything,
  drawWhileNear,
  registerDrawAll,
} from "./draw-when-visible";
import { Scope } from "../../platform/utils/scope";
import { PENDING_ATTR } from "./lazy-rules";
import { SCROLL_REST_MS } from "../../platform/utils/timing";
import { standIn } from "../../platform/utils/stand-in";

// A stand-in IntersectionObserver the test drives by hand.
let observed: {
  el: Element;
  fire: (...hits: boolean[]) => void;
}[] = [];
class FakeObserver {
  constructor(private callback: IntersectionObserverCallback) {}
  observe(el: Element) {
    observed.push({
      el,
      // Several: one batch of reports for it, oldest first.
      fire: (...hits) =>
        this.callback(
          hits.map(
            (hit) =>
              ({
                isIntersecting: hit,
                target: el,
              }) as IntersectionObserverEntry,
          ),
          standIn<IntersectionObserver>(this),
        ),
    });
  }
  unobserve(el: Element) {
    observed = observed.filter((o) => o.el !== el);
  }
  disconnect() {}
}

/** The widget the views are drawn for: its scope. */
let widget = new Scope("widget");
/** Stops the last editor's scroller being owned. */
let unown = () => {};

function editorIn(): HTMLElement {
  const scroller = document.createElement("div");
  scroller.className = "editor-scroll";
  const editor = document.createElement("div");
  editor.className = "ProseMirror";
  scroller.append(editor);
  document.body.append(scroller);
  unown = ownScroller(scroller, { blocks: () => editor });
  return editor;
}

/** The scroller owner's frames, run by hand (frame-loop.ts). */
let frames: FrameRequestCallback[] = [];
const frame = () => {
  if (vi.isFakeTimers()) vi.advanceTimersByTime(16);
  for (const cb of frames.splice(0)) cb(0);
};
beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
    frames.push(cb),
  );
  vi.stubGlobal("cancelAnimationFrame", () => {});
});

afterEach(() => {
  widget.dispose();
  widget = new Scope("widget");
  unown();
  vi.unstubAllGlobals();
  observed = [];
  document.body.replaceChildren();
});

const none = () => {};

/** `el` drawn `top` px below a 500 px screen's top, 40 by 10. */
function placeAt(el: Element, top: number) {
  el.getBoundingClientRect = () =>
    ({ top, bottom: top + 10, left: 0, width: 40, height: 10 }) as DOMRect;
  el.getClientRects = () => [el.getBoundingClientRect()] as never;
}

/** The editor's scroller, a 500 px screen, scrolled. */
function scrolled(editor: HTMLElement) {
  const scroller = editor.parentElement!;
  scroller.getBoundingClientRect = () =>
    ({ top: 0, bottom: 500, height: 500 }) as DOMRect;
  scroller.dispatchEvent(new Event("scroll"));
}

describe("drawWhileNear", () => {
  it("draws at once where nothing can tell what is on screen", () => {
    const draw = vi.fn();
    drawWhileNear(
      document.createElement("span"),
      widget,
      editorIn(),
      draw,
      none,
    );
    expect(draw).toHaveBeenCalledOnce();
  });

  it("draws near the screen and lets go only once scrolling rests far from it, keeping its size", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    vi.useFakeTimers();
    const editor = editorIn();
    const el = editor.appendChild(document.createElement("div"));
    const draw = vi.fn();
    const undraw = vi.fn();
    drawWhileNear(el, widget, editor, draw, undraw);
    const [near] = observed;
    expect(el.hasAttribute(PENDING_ATTR)).toBe(true);
    near.fire(false);
    expect(draw).not.toHaveBeenCalled();
    near.fire(true);
    expect(draw).not.toHaveBeenCalled();
    frame();
    expect(draw).toHaveBeenCalledOnce();
    expect(el.hasAttribute(PENDING_ATTR)).toBe(false);
    // Just past where it was drawn: kept, or a placeholder a few pixels off
    // would be drawn and let go over and over there.
    near.fire(false);
    placeAt(el, 1000);
    scrolled(editor);
    expect(undraw).not.toHaveBeenCalled();
    // Far, and the page at rest.
    placeAt(el, 99_999);
    scrolled(editor);
    expect(undraw).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SCROLL_REST_MS);
    frame();
    expect(undraw).toHaveBeenCalledOnce();
    expect(el.hasAttribute(PENDING_ATTR)).toBe(true);
    expect(el.style.minHeight).toBe("10px");
    near.fire(true);
    frame();
    expect(draw).toHaveBeenCalledTimes(2);
    expect(el.style.minHeight).toBe("");
    vi.useRealTimers();
  });

  it("pulled past an end, it waits for the page to rest before drawing", () => {
    // One that knows its scroller, its reports on screen.
    class Rooted {
      root: Element | null;
      constructor(
        private callback: IntersectionObserverCallback,
        options?: IntersectionObserverInit,
      ) {
        this.root = (options?.root as Element | undefined) ?? null;
      }
      observe(el: Element) {
        observed.push({
          el,
          fire: () =>
            this.callback(
              [
                {
                  isIntersecting: true,
                  target: el,
                  boundingClientRect: { top: 100 } as DOMRect,
                } as IntersectionObserverEntry,
              ],
              standIn<IntersectionObserver>(this),
            ),
        });
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("IntersectionObserver", Rooted);
    const editor = editorIn();
    const scroller = editor.parentElement!;
    const stop = ownScroller(scroller, {
      blocks: () => editor,
      stretched: () => scroller.hasAttribute("data-stretched"),
    });
    const el = editor.appendChild(document.createElement("div"));
    const draw = vi.fn();
    drawWhileNear(el, widget, editor, draw, none);
    scroller.getBoundingClientRect = () =>
      ({ top: 0, bottom: 500, height: 500 }) as DOMRect;
    scroller.setAttribute("data-stretched", "");
    observed[0].fire(true);
    frame();
    expect(draw).not.toHaveBeenCalled();
    scroller.removeAttribute("data-stretched");
    ownerOf(scroller)!.stretchEnded();
    frame();
    expect(draw).toHaveBeenCalledOnce();
    stop();
  });

  it("drawn at once, it is still let go far from the screen", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    vi.useFakeTimers();
    const editor = editorIn();
    const el = editor.appendChild(document.createElement("div"));
    const draw = vi.fn();
    const undraw = vi.fn();
    drawWhileNear(el, widget, editor, draw, undraw, true);
    expect(draw).toHaveBeenCalledOnce();
    expect(el.hasAttribute(PENDING_ATTR)).toBe(false);
    observed[0].fire(true);
    expect(draw).toHaveBeenCalledOnce();
    placeAt(el, -99_999);
    scrolled(editor);
    vi.advanceTimersByTime(SCROLL_REST_MS);
    frame();
    expect(undraw).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("in a line (a formula in a paragraph), it stays drawn far away", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    vi.useFakeTimers();
    const editor = editorIn();
    const el = editor.appendChild(document.createElement("span"));
    const undraw = vi.fn();
    drawWhileNear(el, widget, editor, vi.fn(), undraw, true);
    placeAt(el, -99_999);
    scrolled(editor);
    vi.advanceTimersByTime(SCROLL_REST_MS);
    frame();
    expect(undraw).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("there and back in one batch of reports, it is drawn", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const editor = editorIn();
    const el = editor.appendChild(document.createElement("div"));
    const draw = vi.fn();
    drawWhileNear(el, widget, editor, draw, none);
    observed[0].fire(false, true);
    frame();
    expect(draw).toHaveBeenCalledOnce();
    expect(el.hasAttribute(PENDING_ATTR)).toBe(false);
  });

  it("lets go of one taken out before it was ever near", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const editor = editorIn();
    const el = editor.appendChild(document.createElement("span"));
    drawWhileNear(el, widget, editor, vi.fn(), none);
    expect(observed).toHaveLength(1);
    el.remove();
    widget.dispose();
    expect(observed).toHaveLength(0);
  });

  it("lets go of every view in a scroller no longer owned", () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const editor = editorIn();
    const el = editor.appendChild(document.createElement("span"));
    const disconnect = vi.spyOn(FakeObserver.prototype, "disconnect");
    drawWhileNear(el, widget, editor, vi.fn(), none);
    unown();
    expect(disconnect).toHaveBeenCalledOnce();
    expect(observed).toHaveLength(0);
  });

  it("draws everything not drawn for an export, its pictures loaded too", async () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const editor = editorIn();
    const picture = editor.appendChild(document.createElement("img"));
    picture.loading = "lazy";
    const els = [1, 2].map(() =>
      editor.appendChild(document.createElement("span")),
    );
    const draw = vi.fn();
    for (const el of els) drawWhileNear(el, widget, editor, draw, none);
    const diagrams = vi.fn(async () => {});
    registerDrawAll(editor, diagrams);
    await drawEverything(editor.parentElement!);
    expect(diagrams).toHaveBeenCalledOnce();
    expect(draw).toHaveBeenCalledTimes(2);
    expect(editor.querySelector(`[${PENDING_ATTR}]`)).toBeNull();
    // Off screen it would load only once scrolled near: never, for an export.
    expect(picture.loading).toBe("eager");
  });

  it("lets go of nothing while an export copies the page, and of what is far after", async () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    vi.useFakeTimers();
    const editor = editorIn();
    const el = editor.appendChild(document.createElement("div"));
    const undraw = vi.fn();
    drawWhileNear(el, widget, editor, vi.fn(), undraw, true);
    placeAt(el, -99_999);
    const release = await drawEverything(editor);
    vi.advanceTimersByTime(SCROLL_REST_MS);
    frame();
    expect(undraw).not.toHaveBeenCalled();
    release();
    vi.advanceTimersByTime(SCROLL_REST_MS);
    frame();
    expect(undraw).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});
