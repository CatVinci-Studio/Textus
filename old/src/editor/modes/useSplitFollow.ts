import { useEffect, useRef, type RefObject } from "react";
import { ownerOf } from "../../engine/scroll/scroll-owner";
import { watchContentZoom } from "../../engine/zoom/tab-zoom";
import { heldInZoom, zoomPanesOf } from "../../engine/zoom/zoom-panes";
import { useLatest } from "../../utils/hooks/useLatest";
import type { PreviewHandle } from "../preview-editor";
import {
  followTop,
  previewAnchors,
  sourceAnchors,
  type PaneAnchors,
} from "./split-follow";

type Side = "source" | "preview";

/** The reader's inputs that say which side they are at. */
const READER_INPUTS = ["wheel", "pointerdown", "keydown", "touchstart"];

/** The split view's two sides kept at the same place in the document
 *  (split-follow): returns what each side's scroll event calls. */
const sourceOf = (root: HTMLElement | null) =>
  root?.querySelector<HTMLElement>(".split-source .cm-scroller") ?? null;

export function useSplitFollow(
  tabId: string,
  rootRef: RefObject<HTMLElement | null>,
  previewRef: RefObject<HTMLElement | null>,
  previewHandle: RefObject<PreviewHandle | null>,
): (from: HTMLElement, side: Side) => void {
  // The side the reader last used leads (a wheel, a press, a key in it);
  // the other follows to the same place in the document. Its scroll events
  // alone don't say so: the preview's owner holds its place through a zoom, a block drawn or a
  // picture, and CodeMirror puts its own place back as it measures - none
  // of them the reader's, none to be followed. With the reader's last input
  // outside both (the outline, a menu), either side's own move leads.
  const leader = useRef<Side | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const heard = (e: Event) => {
      const at = e.target instanceof Element ? e.target : null;
      leader.current = at?.closest(".split-preview")
        ? "preview"
        : at?.closest(".split-source")
          ? "source"
          : null;
    };
    for (const kind of READER_INPUTS)
      window.addEventListener(kind, heard, { capture: true, passive: true });
    return () => {
      for (const kind of READER_INPUTS)
        window.removeEventListener(kind, heard, { capture: true });
    };
  }, [rootRef]);
  function follow(from: HTMLElement, side: Side) {
    if (ownerOf(from)?.ownScroll()) return;
    if (leader.current && leader.current !== side) return;
    lead(side);
  }
  /** Both sides' places: each top-level block in each, or none (each
   *  side's ends alone, so by proportion) before the preview has any. */
  function anchors(
    source: HTMLElement,
    preview: HTMLElement,
  ): Record<Side, PaneAnchors> | null {
    const pane = zoomPanesOf(tabId).find(
      (p) => p.kind === "source" && p.scroller === source,
    );
    if (pane?.kind !== "source") return null;
    const blocks = previewHandle.current?.blocks() ?? null;
    const offsets = blocks?.offsets ?? [];
    return {
      source: sourceAnchors(pane.view, offsets),
      preview: previewAnchors(
        preview,
        offsets.length,
        (i) => blocks?.element(i) ?? null,
      ),
    };
  }
  /** The side other than `side` to where `side` is. */
  function lead(side: Side) {
    const source = sourceOf(rootRef.current);
    const preview = previewRef.current;
    if (!source || !preview) return;
    const both = anchors(source, preview);
    if (!both) return;
    const [from, to, scroller] =
      side === "source"
        ? [both.source, both.preview, preview]
        : [both.preview, both.source, source];
    const target = Math.round(followTop(from, to));
    if (Math.abs(scroller.scrollTop - target) < 1) return;
    ownerOf(scroller)?.moveTo(target, undefined, "link");
  }
  const leadLatest = useLatest(lead);
  // A zoom holds the pane under the pointer, which may not move at all:
  // that one leads, and the other follows once the zoom is laid out (the
  // side last used, where the zoom held another tab's).
  useEffect(() => {
    const preview = previewRef.current;
    if (!preview) return;
    return watchContentZoom(() => {
      const source = sourceOf(rootRef.current);
      if (!source) return;
      const held = heldInZoom(tabId)?.scroller;
      leader.current =
        held === preview
          ? "preview"
          : held === source
            ? "source"
            : leader.current;
      leadLatest.current(leader.current === "preview" ? "preview" : "source");
    }, preview);
  }, [tabId, rootRef, previewRef, leadLatest]);

  return follow;
}
