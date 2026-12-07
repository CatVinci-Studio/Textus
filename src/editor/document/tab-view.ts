/** A place in a file: where to open it, or what a list item, task or search
 *  hit points at. */
export interface FilePlace {
  path: string;
  line?: number;
  heading?: string;
  block?: string;
  text?: string;
  page?: number;
  fragment?: string;
}

/** A place in the document in front: its path left out. */
export type DocumentPlace = Omit<FilePlace, "path">;

/** What a tab shows in place of a document: a view or a file editor
 *  someone added, a web page, or one of the app's own pages. The field
 *  names are the kept session's. */
export interface TabView {
  /** Whose it is, by id; "textus" for the app's own pages. */
  plugin: string;
  /** Which of its views, or a file editor's type; a page's name. */
  view: string;
  kind: "view" | "list" | "editor" | "web" | "page";
  /** The file a file editor shows; a web page's address. */
  resource?: string;
  title?: string;
  /** What a view was opened with, until it keeps state of its own. */
  state?: unknown;
  /** The place a file editor was opened at, given to it as its target. */
  target?: FilePlace;
}
