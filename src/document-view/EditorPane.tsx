import {
  memo,
  Suspense,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useSettings, type AgentMode } from "../prefs/SettingsContext";
import { KatexFirst } from "../editor/math/KatexFirst";
import { elasticOverscroll } from "../engine/controls/elastic-overscroll";
import { drawingChanges, goToPlace, placeOf } from "../editor/reading-place";
import type { ScrollPlace } from "../document/last-places";
import { leaveReading, leftBy, readingLeft } from "../editor/tab-left";
import {
  ownerOf,
  ownScroller,
  type ScrollOwner,
} from "../engine/scroll/scroll-owner";
import { STRETCHED_ATTR } from "../engine/controls/elastic-overscroll";
import { whenEditorBuilt } from "../editor/tab-editor";
import { takeArrival } from "../editor/nav-history";
import { lastScroll, rememberScroll } from "../document/last-places";
import { windowTabs } from "../engine/layout/store";
import type { DocTab } from "../document/doc-tabs";
import type { TourAi } from "../utils/events";
import { lazyModule } from "../lazy/lazy-module";
import { lazyComponent } from "../lazy/lazy-component";
import { useDocEndRef } from "./doc-end";
import { registerZoomPane } from "../engine/zoom/zoom-panes";
import { typeColumn, type ColumnType } from "../editor/column-type";
import { SCROLL_PLACE_REST_MS } from "../utils/timing";

// The editor loads with the first document shown, or first once the window
// is idle, so opening a document doesn't wait on it.
const MilkdownEditor = lazyComponent(
  lazyModule("editor", () => import("./MilkdownEditor"), { warm: "first" }),
  (m) => m.ProvidedEditor,
);

interface EditorPaneProps {
  /** The owning tab. */
  tabId: string;
  filePath: string | null;
  /** Read once, at mount; a reload remounts the pane. */
  initialValue: string;
  /** Stable across renders: it takes the tab id rather than closing over
   *  it, so memo isn't defeated. */
  onChange: (tabId: string, markdown: string) => void;
  /** The tab's display name, for the chat window title. */
  docTitle: string;
  /** Whether this is the tab the user is looking at. */
  isActive?: boolean;
  /** The tour's AI, on its practice tab. */
  tour?: TourAi | null;
  /** The tour's AI panel mode, on its practice tab. */
  tourMode?: AgentMode | null;
  /** View › Read Only, for this tab. */
  readOnly?: boolean;
}

/**
 * Every edit re-renders App; only `initialValue` changes, and the editor
 * never reads it after mount, so it is left out to spare hidden tabs.
 */
function sameProps(prev: EditorPaneProps, next: EditorPaneProps): boolean {
  return (Object.keys(next) as (keyof EditorPaneProps)[]).every(
    (key) => key === "initialValue" || prev[key] === next[key],
  );
}

/** The version of tab `tabId`'s file as it was read, or null. */
const versionOf = (tabId: string) =>
  windowTabs<DocTab>().find((tab) => tab.id === tabId)?.disk?.version ?? null;

/**
 * The pane's scroller, written only by its scroll owner
 * (engine/scroll/scroll-owner.ts), which holds the reading place through
 * every change of width, zoom, column and drawing. The column's type
 * (column-type.ts) is sized from the column's width the owner's observer
 * reports, before the page is held, so the type is final when the place
 * is read again.
 */
interface Owned {
  owner: ScrollOwner;
  type: ColumnType;
}

function useOwnedScroller(
  el: RefObject<HTMLDivElement | null>,
): RefObject<Owned | null> {
  const owned = useRef<Owned | null>(null);
  useLayoutEffect(() => {
    const scroller = el.current;
    const column = scroller?.querySelector<HTMLElement>(
      ":scope > [data-frame-column]",
    );
    if (!scroller || !column) return;
    const stop = ownScroller(scroller, {
      blocks: () => scroller.querySelector(".ProseMirror"),
      changing: drawingChanges,
      stretched: () => scroller.hasAttribute(STRETCHED_ATTR),
    });
    const owner = ownerOf(scroller)!;
    const type = typeColumn(column);
    type.ensure();
    owned.current = { owner, type };
    const unwatch = [
      owner.watch(scroller, { rewraps: true }),
      owner.watch(column, {
        rewraps: true,
        resized: (entry) =>
          type.resized(
            entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width,
          ),
      }),
    ];
    return () => {
      for (const off of unwatch) off();
      type.stop();
      // Kept on the ref: the reading it holds is left for the tab's next
      // editor as the pane goes, after this.
      stop();
    };
  }, [el]);
  return owned;
}

/**
 * Where the tab is read. Shown again while its editor was kept, the owner
 * puts its reading place back (WebKit resets a display: none scroller to
 * the top; a zoom or a new width while hidden reflowed it). With a new
 * editor it goes back where the tab's last one was read, or a reopened
 * file where it was read last time - unless the reader or a link moved it
 * first.
 */
function useKeptScroll(
  isActive: boolean | undefined,
  tabId: string,
  filePath: string | null,
  content: string,
) {
  const el = useRef<HTMLDivElement | null>(null);
  const owned = useOwnedScroller(el);
  // Read once, as the pane mounts with its document.
  const [opened] = useState<ScrollPlace | null>(() => {
    if (leftBy(tabId, content)) return readingLeft(tabId);
    return filePath ? lastScroll(filePath, versionOf(tabId)) : null;
  });
  const pending = useRef(opened);
  const saveNow = useReadingFollowed(el, owned, tabId, filePath, pending);
  // Left for the tab's next editor as this pane goes.
  useLayoutEffect(
    () => () => {
      saveNow.current();
      const place =
        pending.current ?? placeOf(owned.current?.owner.anchor() ?? null);
      if (place) leaveReading(tabId, place);
    },
    [tabId, saveNow, owned],
  );
  useLayoutEffect(() => {
    const scroller = el.current;
    const owner = owned.current?.owner;
    const type = owned.current?.type;
    // Shown is enough, in whichever island: only one kept out of sight
    // waits to come back.
    if (
      !scroller ||
      !owner ||
      !type ||
      (!isActive && scroller.clientHeight === 0)
    )
      return;
    const goBack = () => {
      const to = pending.current;
      const root = scroller.querySelector(".ProseMirror");
      if (to && root && goToPlace(owner, root, to)) pending.current = null;
    };
    // Brought to the front by Back or Forward: read where that place was.
    pending.current = takeArrival(tabId) ?? pending.current;
    // Its cleanup runs while the pane is still drawn, before it is hidden.
    const leaving = () => saveNow.current();
    // Mounted out of sight and shown now: its type first, then the place
    // held as it was read.
    if (!pending.current) {
      owner.change("show", type.ensure, owner.anchor() ?? undefined);
      return leaving;
    }
    type.ensure();
    goBack();
    if (!pending.current) return leaving;
    const cancel = whenEditorBuilt(tabId, goBack);
    return () => {
      cancel();
      leaving();
    };
  }, [isActive, tabId, saveNow, owned]);
  return el;
}

/** The reading kept as the reader scrolls, a pause after (the place is
 *  dearer to read than the offset). Returns what keeps a place still to
 *  be kept now, as the pane goes out of sight. */
function useReadingFollowed(
  el: RefObject<HTMLDivElement | null>,
  owned: RefObject<Owned | null>,
  tabId: string,
  filePath: string | null,
  pending: RefObject<ScrollPlace | null>,
): RefObject<() => void> {
  // The path now, for the scroll handler: a saved draft gets one.
  const path = useRef(filePath);
  path.current = filePath;
  const saveNow = useRef(() => {});
  useEffect(() => {
    const scroller = el.current;
    if (!scroller) return;
    let timer: number | undefined;
    const save = () => {
      window.clearTimeout(timer);
      timer = undefined;
      const place = placeOf(owned.current?.owner.anchor() ?? null);
      const version = versionOf(tabId);
      if (place && path.current && version !== null)
        rememberScroll(path.current, place, version);
    };
    // Only while it is shown: a hidden one has nothing to say.
    const keep = () => {
      if (scroller.clientHeight === 0) return;
      // Moved before the editor could go back: the reader's place wins.
      if (!owned.current?.owner.ownScroll()) pending.current = null;
      window.clearTimeout(timer);
      timer = window.setTimeout(save, SCROLL_PLACE_REST_MS);
    };
    scroller.addEventListener("scroll", keep, { passive: true });
    saveNow.current = () => {
      if (timer !== undefined) save();
    };
    return () => {
      scroller.removeEventListener("scroll", keep);
      window.clearTimeout(timer);
    };
  }, [el, owned, tabId, pending]);
  return saveNow;
}

/** A Mac's page gives at either end, short documents too. The iPhone's web
 *  view stretches by itself. */
function useElasticPage(el: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const scroller = el.current;
    const content = scroller?.firstElementChild;
    if (!scroller || !(content instanceof HTMLElement)) return;
    return elasticOverscroll(scroller, content);
  }, [el]);
}

export const EditorPane = memo(function EditorPane({
  tabId,
  filePath,
  docTitle,
  initialValue,
  onChange,
  isActive,
  tour,
  tourMode,
  readOnly,
}: EditorPaneProps) {
  // No file yet: still an editable blank canvas. The path is not a remount
  // key, since saving or renaming is the same document and a remount drops
  // undo history and pending edits; new content bumps reloadKey instead.
  const { settings } = useSettings();
  const handleChange = useCallback(
    (markdown: string) => onChange(tabId, markdown),
    [onChange, tabId],
  );
  const scrollRef = useKeptScroll(isActive, tabId, filePath, initialValue);
  useElasticPage(scrollRef);
  const endRef = useDocEndRef(tabId);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    return registerZoomPane(tabId, {
      kind: "rendered",
      scroller,
      content: () => scroller.querySelector(".milkdown"),
    });
  }, [tabId, scrollRef]);

  return (
    // The column held where it was as the island changes width (carry.ts).
    <div
      className="editor-scroll tx-scroll-reveal"
      ref={scrollRef}
      data-frame-carry=""
    >
      <div
        data-frame-column=""
        className={`editor-content ${settings.typewriterMode ? "typewriter-active" : ""}`}
      >
        <Suspense fallback={null}>
          <KatexFirst markdown={initialValue}>
            <MilkdownEditor
              tabId={tabId}
              filePath={filePath}
              docTitle={docTitle}
              initialValue={initialValue}
              onChange={handleChange}
              isActive={isActive}
              tour={tour}
              tourMode={tourMode}
              readOnly={readOnly}
            />
          </KatexFirst>
        </Suspense>
        <div className="doc-end" ref={endRef} />
      </div>
    </div>
  );
}, sameProps);
