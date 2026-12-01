import type { EditorView } from "@milkdown/kit/prose/view";
import { enter, glideAfter } from "../../engine/controls/moves";
import { measure, play } from "../../engine/motion/flip";
import { Cascade } from "../../engine/controls/cascade";
import { UnitReveal } from "./unit-reveal";
import { revealFrames } from "../../engine/motion/reveal";
import { inlineSentence } from "./sentence-diff";
import {
  hunksText,
  layoutOps,
  type SentenceFeed,
  type StreamLayout,
  type StreamOp,
} from "./sentence-stream";
import type { SentenceHunk } from "./sentence-diff";
import { pendingEditKey, type PendingSentence } from "./pending-types";
import { windowTabs } from "../../engine/layout/store";
import { keepReveals } from "./kept-reveals";
import { renderPendingHtml } from "./pending-fill";
import { proposalDocPath } from "./pending-doc-pictures";

/** New text coming into the document: one reveal per proposal and the green
 *  text it fills in. DOM side effects only, kept outside the editor state
 *  as streamed text can arrive before its widget exists. */

interface InsertAnimation {
  callId: string;
  /** Full text known so far - grows while the proposal streams. */
  target: string;
  /** Paces `target` onto the screen a unit at a time. */
  reveal: UnitReveal;
  /** The text the widget last drew: a frame with nothing new draws
   *  nothing, so the DOM under the caret stays as it is. */
  drawn: string | null;
  /** False while more streamed text may still arrive (keeps the caret). */
  done: boolean;
  span: HTMLSpanElement | null;
  /** Stops the reveal's frames while they run. */
  frame: (() => void) | null;
  /** The view that drew the widget - the reveal's only way to dispatch the
   *  `settle` meta that finally offers Accept/Reject for this preview. */
  view: EditorView | null;
  /** The settle meta was dispatched - never dispatch it twice. */
  settled: boolean;
  /** Its text is whole but the call's own arguments aren't in yet: it
   *  lands, and stays undecided. */
  awaitingFinal: boolean;
  /** Set when the text is laid out sentence by sentence as it streams;
   *  `span` is then only the sentence being written. */
  stream: StreamState | null;
  /** New text in a line of a paragraph: what of it has come in, for the
   *  next batch to fade in on its own. */
  words: Cascade | null;
  /** A rewrite by sentences: its changes as they stream, `target` being
   *  their texts one after another. */
  ops: StreamOp[] | null;
  /** ...and the run with the completed ones made (the backend's). */
  hunks: SentenceHunk[] | null;
}

/** A rewrite being laid out sentence by sentence while it streams. */
export interface StreamState {
  /** The original's units (markdown), as the backend sent them. */
  sentences: string[];
  layout: StreamLayout;
  /** How many changes `layout` had complete: one more is a landing. */
  landed: number;
  /** `layoutSignature` of the layout the decorations were last built
   *  from: a different one asks for a rebuild (`relayout`). */
  drawn: string;
  relayoutQueued: boolean;
  /** The new text each change's widget was drawn with, by change index, to
   *  tell a just-completed sentence from one a re-alignment changed. */
  shown: Map<number, { after: string; at: number }>;
  /** The change index the sentence being written was drawn as. */
  partialIndex: number | null;
  /** The struck originals whose strike has drawn in. */
  struck: Set<string>;
  /** Set once stopped mid-stream: the text it keeps. */
  stopped?: string | null;
  /** The completed changes as last drawn. */
  changes: PendingSentence[];
  /** When the text last landed: the beat its changes enter on, in the text
   *  and in the margin. */
  landedAt: number;
}

export const animations = new Map<string, InsertAnimation>();

export function newAnimation(
  callId: string,
  text: string,
  done: boolean,
): InsertAnimation {
  // Text lands a paragraph at a time - new writing, and a rewrite laid out
  // sentence by sentence (StreamState) too.
  const reveal = new UnitReveal(true);
  reveal.update(text, done, performance.now());
  return {
    callId,
    target: text,
    reveal,
    drawn: null,
    done,
    span: null,
    frame: null,
    view: null,
    settled: false,
    awaitingFinal: false,
    stream: null,
    words: null,
    ops: null,
    hunks: null,
  };
}

/** The layout's shape - what decides whether the decorations must be
 *  rebuilt; the partial sentence's growing text is not part of it (its span
 *  is updated in place). */
export function layoutSignature(layout: StreamLayout): string {
  const pieces = layout.pieces
    .map((p) => `c${p.start}-${p.end}:${textKey(p.after)}`)
    .join(",");
  // Without a partial sentence the progress cursor stands on `reached`.
  const partial = layout.partial
    ? `${layout.partial.rewrites ?? "i"}@${layout.partial.at}`
    : `-${layout.reached}`;
  return `${pieces}|${partial}`;
}

/** A short, stable key for a widget's text: a widget with the same key is
 *  kept as it is, so its key has to change with what it shows. */
export function textKey(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++)
    h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** The streaming rewrite's layout for what is on screen now: each change
 *  where its op says it goes, the one being typed as the partial. */
export function refreshStream(anim: InsertAnimation) {
  const s = anim.stream;
  if (!s) return;
  const done = anim.done && anim.reveal.caughtUp;
  s.layout = layoutOps(
    s.sentences,
    anim.ops ?? [],
    anim.reveal.text.length,
    done,
  );
  if (s.layout.pieces.length !== s.landed) {
    s.landed = s.layout.pieces.length;
    s.landedAt = performance.now();
  }
  if (layoutSignature(s.layout) !== s.drawn) queueRelayout(anim);
}

/** Rebuilds the decorations after the current dispatch (this runs inside
 *  decoration draws too) but before paint; the text below glides. */
function queueRelayout(anim: InsertAnimation) {
  const s = anim.stream;
  const view = anim.view;
  if (!s || !view || s.relayoutQueued) return;
  s.relayoutQueued = true;
  queueMicrotask(() => {
    s.relayoutQueued = false;
    if (view.isDestroyed || animations.get(anim.callId) !== anim) return;
    const before = measure(onScreenBlocks(view.dom));
    view.dispatch(
      view.state.tr.setMeta(pendingEditKey, {
        type: "relayout",
        callId: anim.callId,
      }),
    );
    play(before, { duration: "--dur-base", easing: "--ease-out" });
  });
}

/** The document's top-level blocks on screen - the ones a landing can move
 *  where the eye is. */
function onScreenBlocks(root: HTMLElement): Element[] {
  const bottom = window.innerHeight;
  return [...root.children].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < bottom;
  });
}

export function updateAnimation(
  anim: InsertAnimation,
  text: string,
  done: boolean,
) {
  anim.target = text;
  anim.done = done;
  anim.reveal.update(text, done, performance.now());
}

/** Whether the callId's text is still being revealed or may still grow;
 *  the preview stays undecidable meanwhile. */
export function stillRevealing(callId: string): boolean {
  const anim = animations.get(callId);
  if (!anim) return false;
  // Empty text is done only once the arguments are final (a `delete` has no
  // widget to settle it); mid-stream it means none has arrived yet.
  if (anim.awaitingFinal) return true;
  if (anim.target.length === 0) return !anim.done;
  return !anim.done || !anim.reveal.caughtUp;
}

/** Once the reveal completes, settles the preview. Deferred a tick, as this
 *  also runs inside decoration draws, where dispatch can't re-enter. */
export function maybeSettle(callId: string) {
  const anim = animations.get(callId);
  if (!anim || anim.settled || stillRevealing(callId)) return;
  const view = anim.view;
  if (!view) return; // no widget drawn yet - its toDOM will retry
  anim.settled = true;
  window.setTimeout(() => {
    if (view.isDestroyed) return;
    view.dispatch(
      view.state.tr.setMeta(pendingEditKey, { type: "settle", callId }),
    );
  }, 0);
}

export function stopFrame(anim: InsertAnimation) {
  anim.frame?.();
  anim.frame = null;
}

export function renderAnimation(anim: InsertAnimation) {
  if (!anim.span) return;
  const text = anim.stream
    ? inlineSentence(anim.stream.layout.partial?.text ?? "")
    : anim.reveal.text;
  anim.span.classList.toggle(
    "pending-insert-typing",
    !anim.reveal.caughtUp || !anim.done,
  );
  // Drawn only when what it shows changed: WebKit scrolls the caret back
  // into view on each DOM change under it.
  const fresh = anim.span.dataset.drawn !== "true";
  if (text === anim.drawn && !fresh) return;
  // A widget made again (its decoration redrawn) shows what was on screen
  // already: drawn, nothing entering.
  const redrawn = fresh && anim.drawn !== null && text === anim.drawn;
  const shown = fresh ? "" : (anim.drawn ?? "");
  const before = fresh ? 0 : anim.span.children.length;
  const height = fresh ? 0 : anim.span.offsetHeight;
  renderPendingHtml(anim.span, text, proposalDocPath(anim.view));
  anim.drawn = text;
  anim.span.dataset.drawn = "true";
  // Each landed block fades in rising, all at once. Text replaced rather
  // than added to shows at once.
  if (redrawn || !text.startsWith(shown)) return;
  // In a line of a paragraph the landed batch fades in as one; what was
  // there before stays.
  if (anim.span.dataset.blocks !== "true") {
    anim.words ??= new Cascade();
    if (fresh) anim.words.settle(anim.span);
    else anim.words.play(anim.span, { together: true });
    return;
  }
  for (const el of [...anim.span.children].slice(before))
    enter(el, { from: "up", distance: "md", duration: "--dur-slow" });
  // The text below glides down, measured in a microtask: after ProseMirror
  // puts the widget in, before paint, so nothing jumps for a frame.
  const span = anim.span;
  const push = () => {
    const root = span.closest(".ProseMirror");
    if (root) glideAfter(span, span.offsetHeight - height, root);
  };
  if (span.isConnected) push();
  else queueMicrotask(push);
}

/** Types the text out a frame at a time until it has caught up with what
 *  has arrived; the next fragment starts it again. */
export function ensureTicking(anim: InsertAnimation) {
  // Laid out sentence by sentence, the reveal runs with no span at all:
  // between sentences, or while one repeats its original, none is drawn.
  if (anim.frame !== null) return;
  if (anim.stream ? !anim.view : anim.span === null) return;
  if (anim.reveal.caughtUp) {
    refreshStream(anim);
    renderAnimation(anim);
    return;
  }
  anim.frame = revealFrames(
    anim.reveal,
    () => {
      refreshStream(anim);
      renderAnimation(anim);
    },
    () => {
      anim.frame = null;
      maybeSettle(anim.callId);
    },
  );
}

export function dropAnimation(callId: string) {
  const anim = animations.get(callId);
  if (!anim) return;
  stopFrame(anim);
  animations.delete(callId);
}

/** An editor going: its reveals let go of it. Those its document keeps
 *  stay (without the view) while its tab is open; the rest go. One still
 *  streaming starts over, but is the tab's to drop as it closes. The window
 *  drops a closing tab before its editor goes. */
export function releaseView(
  view: EditorView,
  previews: { callId: string; streaming?: boolean }[],
  path: string | null,
) {
  const open =
    path !== null &&
    windowTabs<{ id: string; path?: string | null }>().some(
      (tab) => tab.path === path,
    );
  const kept = open ? previews.map((p) => p.callId) : [];
  const drawn = open
    ? previews.filter((p) => !p.streaming).map((p) => p.callId)
    : [];
  for (const [callId, anim] of animations) {
    if (anim.view !== view && !previews.some((p) => p.callId === callId))
      continue;
    stopFrame(anim);
    anim.view = null;
    anim.span = null;
    if (!drawn.includes(callId)) animations.delete(callId);
  }
  if (path !== null) keepReveals(path, kept, dropAnimation);
}

/** Feeds streamed text into the callId's green widget, and once more with
 *  `done`. The widget picks the state up whenever it is created. */
export function streamPendingInsertText(
  callId: string,
  text: string,
  done: boolean,
  final = done,
  /** A rewrite by sentences: its changes so far, `text` their texts. */
  sentences?: SentenceFeed,
) {
  const existing = animations.get(callId);
  if (!existing) {
    const anim = newAnimation(callId, text, done);
    anim.awaitingFinal = done && !final;
    anim.ops = sentences?.ops ?? null;
    anim.hunks = sentences?.hunks ?? null;
    animations.set(callId, anim);
    return;
  }
  existing.awaitingFinal = done && !final;
  if (sentences) {
    existing.ops = sentences.ops;
    existing.hunks = sentences.hunks ?? existing.hunks;
  }
  // `done` can reopen: a widget drawn early creates the entry with
  // done=true, or the reveal would settle mid-stream.
  updateAnimation(existing, text, done);
  ensureTicking(existing);
  renderAnimation(existing);
  maybeSettle(callId);
}

/** What a stopped rewrite keeps, as it reads on screen: its completed
 *  changes made, the originals of the rest. Null: none completed;
 *  undefined: not laid out by sentence. */
export function stopRewrite(callId: string): string | null | undefined {
  const anim = animations.get(callId);
  const s = anim?.stream;
  if (!s) return undefined;
  s.stopped ??= anim.hunks ? hunksText(anim.hunks) : null;
  return s.stopped;
}

/** What `stopRewrite` kept of the callId's rewrite, also for the stopped
 *  turn's re-add. Undefined when not stopped or not laid out by sentence. */
export function stoppedRewrite(callId: string): string | null | undefined {
  return animations.get(callId)?.stream?.stopped;
}
