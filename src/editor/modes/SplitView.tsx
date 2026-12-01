import { useDeferredValue, useEffect, useRef } from "react";
import { SplitPreview } from "./SplitPreview";
import { DocSourceEditor } from "./lazy-doc-source-editor";
import {
  elasticOverscroll,
  STRETCHED_ATTR,
} from "../../engine/controls/elastic-overscroll";
import { ownerOf, ownScroller } from "../../engine/scroll/scroll-owner";
import { watchContentZoom } from "../../engine/zoom/tab-zoom";
import "./SplitView.css";
import { registerZoomPane } from "../../engine/zoom/zoom-panes";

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
    if (!scroller) return;
    const stopOwner = ownScroller(scroller, {
      blocks: () => scroller.querySelector(".ProseMirror"),
      stretched: () => scroller.hasAttribute(STRETCHED_ATTR),
    });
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

  // The side the reader last scrolled leads; the other follows by
  // proportion. A side moved to follow is known by its owner, so its own
  // scroll event (frames later on WebKitGTK) never steers the leader back.
  const leader = useRef<"source" | "preview">("source");
  function follow(
    from: HTMLElement,
    to: HTMLElement,
    side: "source" | "preview",
  ) {
    if (ownerOf(from)?.ownScroll("link")) return;
    leader.current = side;
    const range = from.scrollHeight - from.clientHeight;
    const ratio = range > 0 ? from.scrollTop / range : 0;
    const target = Math.round(ratio * (to.scrollHeight - to.clientHeight));
    if (Math.abs(to.scrollTop - target) < 1) return;
    ownerOf(to)?.moveTo(target, undefined, "link");
  }
  // A zoom holds the pane under the pointer, which may not move at all:
  // the other follows it once the zoom is laid out.
  useEffect(() => {
    const preview = previewRef.current;
    if (!preview) return;
    return watchContentZoom(() => {
      const source = sourceScroller();
      if (!source) return;
      if (leader.current === "source") follow(source, preview, "source");
      else follow(preview, source, "preview");
    }, preview);
  });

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
