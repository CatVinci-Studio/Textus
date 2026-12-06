// The only way another layer touches a document. The editor knows nothing
// of AI, plugins or panels: they read, change and mark the document through
// this interface.
//
// A draft: each part is fixed when the first code that needs it moves in
// (plans: step 1 read/change/view, step 5 layers).

export type BlockId = string;

/** One top-level block of the document, as the Markdown it saves to. */
export interface Block {
  id: BlockId;
  markdown: string;
}

export interface Position {
  block: BlockId;
  /** Characters into the block's text. */
  offset: number;
}

export interface Range {
  from: Position;
  to: Position;
}

export interface Selection extends Range {
  text: string;
}

/** Replace one block with Markdown; an empty string removes it. */
export interface Change {
  block: BlockId;
  markdown: string;
}

/** Something drawn over the text. The editor draws it and reports clicks;
 *  what it means belongs to whoever owns the layer. */
export interface Mark {
  id: string;
  range: Range;
  /** Picks the drawing: "insert", "delete", "note", "found". */
  kind: string;
  /** Shown beside the text, in the margin. */
  note?: string;
}

export interface Layer {
  set(marks: readonly Mark[]): void;
  onActivate(listener: (mark: Mark) => void): () => void;
}

/** Zoom is these two numbers and nothing else. */
export interface View {
  /** CSS pixels. */
  fontSize: number;
  /** CSS pixels. */
  columnWidth: number;
}

export interface Editor {
  markdown(): string;
  blocks(): readonly Block[];
  selection(): Selection | null;
  /** All the changes are one step of undo. */
  apply(changes: readonly Change[]): void;
  layer(name: string): Layer;
  view(): View;
  setView(view: Partial<View>): void;
  on(event: "change" | "selection" | "view", listener: () => void): () => void;
}
