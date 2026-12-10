import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { editorViewCtx, serializerCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { leaveHistory } from "../../editor/left-history";
import { unwrittenOf } from "../../editor/undo-file";
import { historyWeight } from "../../editor/history-budget";
import { whenIdle } from "../../platform/lazy/lazy-module";
import { registerTabEditor } from "../../editor/tab-editor";
import { leaveTab } from "../../editor/tab-left";
import { singleTildeCtx } from "../../editor/opened-from";
import {
  readSourceBlocks,
  sourceBlocksFrom,
  sourceStretches,
  writePreservingSource,
} from "../../editor/markdown/source-preserving";
import type {
  SourceBlocks,
  SourceStretches,
} from "../../editor/markdown/source-parts";
import { useLatest } from "../../platform/utils/hooks/useLatest";

/** How one tab's editor hands its markdown to the tab: debounced reports,
 *  and the immediate flush. */
export interface DocumentReporting {
  reportedDocRef: { current: ProseNode | null };
  reportedMarkdownRef: { current: string | null };
  /** The text this editor opened with. */
  openedValueRef: { readonly current: string };
  /** The editor from the moment it is mounted until it goes: what it
   *  leaves is read from it, not through the runner, which knows it only
   *  a render later. */
  liveRef: { current: Ctx | null };
  /** The editor has mounted with `doc`, read from the opened file, or as
   *  the tab's last editor left it with that pairing (`kept`). */
  onMounted: (ctx: Ctx, doc: ProseNode, kept?: SourceStretches | null) => void;
  reportDoc: (ctx: Ctx, doc: ProseNode) => void;
  /** What a save writes for `doc`: the file's own text where unchanged. */
  textOf: (ctx: Ctx, doc: ProseNode) => string;
  /** How the opened text pairs with `doc`, to leave for the tab's next
   *  editor; null unless `doc` is the one it opened as. */
  keepSource: (doc: ProseNode) => SourceStretches | null;
}

/** What a save writes for a doc: the opened file, paired block by block
 *  with the doc it opened as (`pair`), so unchanged blocks are written as
 *  the file has them and an unedited document stays byte-identical. */
function useFileText(openedValueRef: { readonly current: string }) {
  const mountDocRef = useRef<ProseNode | null>(null);
  const sourceRef = useRef<SourceBlocks | null>(null);
  // Without that pairing: a doc that serializes as it opened is reported as
  // the file's own text.
  const mountMarkdownRef = useRef<string | null>(null);
  // Paired once the tab is drawn (a long file is parsed again for it), or
  // at once when its text is wanted first.
  const pendingRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      pendingRef.current = null;
    },
    [],
  );
  const pair = useCallback(
    (ctx: Ctx, doc: ProseNode, kept?: SourceStretches | null) => {
      mountDocRef.current = doc;
      sourceRef.current =
        kept?.text === openedValueRef.current
          ? sourceBlocksFrom(kept, doc)
          : null;
      pendingRef.current = null;
      if (sourceRef.current) return;
      const run = () => {
        if (pendingRef.current !== run) return;
        pendingRef.current = null;
        sourceRef.current = readSourceBlocks(ctx, openedValueRef.current, doc);
      };
      pendingRef.current = run;
      whenIdle(run);
    },
    [openedValueRef],
  );
  const textOf = useCallback(
    (ctx: Ctx, doc: ProseNode) => {
      pendingRef.current?.();
      const source = sourceRef.current;
      if (source) return writePreservingSource(ctx, source, doc);
      const serializer = ctx.get(serializerCtx);
      const mountDoc = mountDocRef.current;
      if (mountDoc && mountMarkdownRef.current === null)
        mountMarkdownRef.current = serializer(mountDoc);
      const markdown = serializer(doc);
      return markdown === mountMarkdownRef.current
        ? openedValueRef.current
        : markdown;
    },
    [openedValueRef],
  );
  /** The pairing to leave with `doc` for the tab's next editor: only
   *  while `doc` is still the one it was worked out for. */
  const keep = useCallback(
    (doc: ProseNode): SourceStretches | null =>
      sourceRef.current && doc === mountDocRef.current
        ? sourceStretches(sourceRef.current)
        : null,
    [],
  );
  return { pair, textOf, keep };
}

export function useDocumentReporting(
  initialValue: string,
  onChange: (markdown: string) => void,
): DocumentReporting {
  const onChangeRef = useLatest(onChange);
  // The doc and markdown last handed to onChange, for flushing an edit the
  // debounce still holds.
  const reportedDocRef = useRef<ProseNode | null>(null);
  const reportedMarkdownRef = useRef<string | null>(null);
  const openedValueRef = useRef(initialValue);
  const liveRef = useRef<Ctx | null>(null);
  const { pair, textOf, keep } = useFileText(openedValueRef);
  const onMounted = useCallback(
    (ctx: Ctx, doc: ProseNode, kept?: SourceStretches | null) => {
      liveRef.current = ctx;
      reportedDocRef.current = doc;
      pair(ctx, doc, kept);
    },
    [pair],
  );
  const reportDoc = useCallback(
    (ctx: Ctx, doc: ProseNode) => {
      const value = textOf(ctx, doc);
      reportedMarkdownRef.current = value;
      onChangeRef.current(value);
    },
    [onChangeRef, textOf],
  );
  return {
    reportedDocRef,
    reportedMarkdownRef,
    openedValueRef,
    liveRef,
    onMounted,
    reportDoc,
    textOf,
    keepSource: keep,
  };
}

/** Registers this editor's flush under its tab, and leaves what the tab's
 *  next editor opens from as it goes. */
export function useEditorFlush(
  tabId: string,
  {
    reportedDocRef,
    reportedMarkdownRef,
    openedValueRef,
    liveRef,
    reportDoc,
    keepSource,
  }: DocumentReporting,
  /** The file it shows: what it leaves is for that file only. */
  filePathRef: { readonly current: string | null },
) {
  const flush = useCallback(() => {
    const ctx = liveRef.current;
    if (!ctx) return null;
    const { doc } = ctx.get(editorViewCtx).state;
    const reported = reportedDocRef.current;
    if (reported && !doc.eq(reported)) {
      reportedDocRef.current = doc;
      reportDoc(ctx, doc);
    }
    return reportedMarkdownRef.current;
  }, [liveRef, reportDoc, reportedDocRef, reportedMarkdownRef]);
  // The debounce reports the same doc again later: a harmless repeat.
  useEffect(() => registerTabEditor(tabId, "flush", flush), [tabId, flush]);
  // Let go when its tab leaves the front: what was typed a moment before
  // goes out first, then the editor's own state for the tab's next one,
  // taken once - the undo file is written from it when the tab lets go
  // of it (tab-left.ts), not now.
  const leave = useLatest(() => {
    const ctx = liveRef.current;
    if (!ctx) return;
    const markdown = flush() ?? openedValueRef.current;
    const { state } = ctx.get(editorViewCtx);
    const history = leaveHistory(state);
    leaveTab(tabId, {
      path: filePathRef.current,
      markdown,
      doc: state.doc.toJSON(),
      selection: state.selection.toJSON(),
      history,
      singleTilde: ctx.get(singleTildeCtx.key),
      source:
        markdown === openedValueRef.current ? keepSource(state.doc) : null,
      unwritten: history ? unwrittenOf(ctx) : null,
      // Its text, the document as JSON (twice the text) and its history
      // as plain data (about twice the editor's).
      bytes:
        markdown.length * 2 +
        state.doc.content.size * 4 +
        historyWeight(state) * 2,
    });
  });
  useLayoutEffect(() => () => leave.current(), [leave]);
}
