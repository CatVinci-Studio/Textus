import { useDeferredValue, useEffect, useRef } from "react";
import { SplitPreview } from "./SplitPreview";
import { DocSourceEditor } from "./lazy-doc-source-editor";
import { elasticOverscroll } from "../../engine/controls/elastic-overscroll";
import { ownerOf } from "../../engine/scroll/scroll-owner";
import { watchContentZoom } from "../../engine/zoom/tab-zoom";
import "./SplitView.css";
import { heldInZoom, registerZoomPane } from "../../engine/zoom/zoom-panes";
import { ownDocumentScroller } from "../document-scroller";

type Side = "source" | "preview";

/** The reader's inputs that say which side they are at. */
const READER_INPUTS = ["wheel", "pointerdown", "keydown", "touchstart"];

/**
 * Split view: editable markdown source on the left, the document as the
 * editor draws it on the right, read-only. Scrolling follows by proportion;
 * the side the user scrolls leads.
 */
export function SplitView({
  tabId,
  content,
  filePath,
  typewriter,
  onChange,
  readOnly,
}: {
  tabId: string;
  content: string;
  filePath: string | null;
  typewriter: boolean;
  onChange: (markdown: string) => void;
  readOnly: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const sourceScroller = () =>
    rootRef.current?.querySelector<HTMLElement>(".split-source .cm-scroller") ??
    null;
  // Typing stays responsive on long documents: the preview renders the
  // deferred value and catches up a beat later.
  const deferred = useDeferredValue(content);
  useEffect(() => {
    const scroller = previewRef.current;
    const column = scroller?.firstElementChild;
    if (!scroller || !column) return;
    // Held as the tab's page is: never at a block about to be drawn, and
    // through the divider or the window changing its width.
    const stopOwner = ownDocumentScroller(scroller, column);
    const stopPane = registerZoomPane(tabId, {
      kind: "rendered",
      scroller,
      content: () => scroller.querySelector(".milkdown"),
    });
    return () => {
      stopPane();
      stopOwner();
    };
  }, [tabId]);
  // The preview gives at either end as the source beside it does, on a Mac.
  useEffect(() => {
    const preview = previewRef.current;
    const content = preview?.firstElementChild;
    if (!preview || !(content instanceof HTMLElement)) return;
    return elasticOverscroll(preview, content);
  }, []);

  // The side the reader last used leads (a wheel, a press, a key in it);
  // the other follows by proportion. Its scroll events alone don't say so:
  // the preview's owner holds its place through a zoom, a block drawn or a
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
  }, []);
  function follow(from: HTMLElement, to: HTMLElement, side: Side) {
    if (ownerOf(from)?.ownScroll()) return;
    if (leader.current && leader.current !== side) return;
    lead(from, to);
  }
  function lead(from: HTMLElement, to: HTMLElement) {
    const range = from.scrollHeight - from.clientHeight;
    const ratio = range > 0 ? from.scrollTop / range : 0;
    const target = Math.round(ratio * (to.scrollHeight - to.clientHeight));
    if (Math.abs(to.scrollTop - target) < 1) return;
    ownerOf(to)?.moveTo(target, undefined, "link");
  }
  // A zoom holds the pane under the pointer, which may not move at all:
  // that one leads, and the other follows once the zoom is laid out (the
  // side last used, where the zoom held another tab's).
  useEffect(() => {
    const preview = previewRef.current;
    if (!preview) return;
    return watchContentZoom(() => {
      const source = sourceScroller();
      if (!source) return;
      const held = heldInZoom(tabId)?.scroller;
      leader.current =
        held === preview
          ? "preview"
          : held === source
            ? "source"
            : leader.current;
      if (leader.current === "preview") lead(preview, source);
      else lead(source, preview);
    }, preview);
  }, [tabId]);

  return (
    <div ref={rootRef} className="split-view">
      <div className="split-view-panes">
        <DocSourceEditor
          className="split-source"
          tabId={tabId}
          value={content}
          docPath={filePath}
          typewriter={typewriter}
          onChange={onChange}
          readOnly={readOnly}
          onScroll={(scroller) =>
            previewRef.current && follow(scroller, previewRef.current, "source")
          }
        />
        <div
          ref={previewRef}
          className="split-preview tx-scroll-reveal"
          data-frame-carry=""
          onScroll={(e) => {
            const source = sourceScroller();
            if (source) follow(e.currentTarget, source, "preview");
          }}
        >
          <SplitPreview markdown={deferred} filePath={filePath} />
        </div>
      </div>
    </div>
  );
}
