// The editor's interface: what code outside the editor - Textus's own
// assistant, what others add to it - does with a document. It has five
// parts; whoever is not putting the editor together takes them from here.

// Read: the document as Markdown, its blocks, the selection.
export {
  type BlockTarget,
  type DocumentSnapshot,
  type MarkdownBlock,
  type MarkdownMatch,
  cachedDocument,
  cachedDocumentMarkdown,
  caretContext,
  composeMarkdownEdit,
  documentMarkdown,
  headingAt,
  headingTrail,
  matchTarget,
  readSelection,
  serializeBlocks,
  serializeRange,
} from "./markdown/doc-markdown";
export {
  type BlockKind,
  PICTURES_IN_TEXT,
  type SentBlock,
  blockIds,
  blockKind,
  isPicture,
  resolveBlockEdit,
  resolveBlockTarget,
  textParagraphs,
} from "./markdown/doc-blocks";

// Change: edits made for someone else: undoable, marked with who made them.
export {
  openToText,
  parseMarkdownSource,
  replaceWithMarkdown,
} from "./markdown/parse-markdown-source";
export {
  type ChangeSource,
  changeSource,
  markChangeSource,
} from "./change-source";

// Layers: marks put over the text, which the editor draws.
export {
  type LayerMark,
  Marks,
  blockMark,
  drawsLayer,
  textMark,
  widgetMark,
} from "./layers/layers";

// Subscribe: hearing of changes, and reaching the editor in front.
export { type EditorRunner } from "./useEditorRunner";
export { takeChangeSource } from "./change-source";

// View: the size the text is shown at (a tab's zoom); the column's width is
// the contentWidth setting.
export {
  contentZoom,
  onZoomLayout,
  setWindowZoom,
  watchContentZoom,
  zoomAt,
  zoomChange,
} from "../ui/zoom/tab-zoom";
