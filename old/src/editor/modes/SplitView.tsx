import { useDeferredValue, useEffect, useRef } from "react";
import { SplitPreview } from "./SplitPreview";
import { DocSourceEditor } from "./lazy-doc-source-editor";
import { elasticOverscroll } from "../../engine/controls/elastic-overscroll";
import "./SplitView.css";
import { registerZoomPane } from "../../engine/zoom/zoom-panes";
import type { PreviewHandle } from "../preview-editor";
import { useSplitFollow } from "./useSplitFollow";
import { ownDocumentScroller } from "../document-scroller";

/**
 * Split view: editable markdown source on the left, the document as the
 * editor draws it on the right, read-only. Scrolling follows by the
 * document's blocks (split-follow); the side the user scrolls leads.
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
  const previewHandle = useRef<PreviewHandle | null>(null);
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

  const follow = useSplitFollow(tabId, rootRef, previewRef, previewHandle);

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
          onScroll={(scroller) => follow(scroller, "source")}
        />
        <div
          ref={previewRef}
          className="split-preview tx-scroll-reveal"
          data-frame-carry=""
          onScroll={(e) => follow(e.currentTarget, "preview")}
        >
          <SplitPreview
            markdown={deferred}
            filePath={filePath}
            handleRef={previewHandle}
          />
        </div>
      </div>
    </div>
  );
}
