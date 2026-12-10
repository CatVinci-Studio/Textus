import { mathDelims } from "./math/math-source";
import { codeEnds, isCodeSpan } from "./marks/code-source";
import { innerRange, isSpan } from "./marks/span-source";
import { textWithPositions } from "./text-positions";
import { expect, vi } from "vitest";
import { editorViewCtx, serializerCtx, type Editor } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import {
  readSourceBlocks,
  writePreservingSource,
} from "./markdown/source-preserving";
import type { Settings } from "../platform/prefs/SettingsContext";
import { createTestEditor } from "./editor-test-kit";

// Test-only: the editor of createTestEditor driven as a keyboard drives it,
// for key and typing tests that need no real browser. Keys reach the editor
// as DOM keydowns, so its keymaps and handlers run; what the browser itself
// does with a key (moving the caret by an arrow) doesn't happen here.

// What jsdom lacks for the editor: a diagram never renders, CSS.escape.
vi.mock("mermaid", () => ({
  default: { initialize() {}, render: () => new Promise(() => {}) },
}));
const css = (globalThis.CSS ?? {}) as { escape?: (value: string) => string };
css.escape ??= (value) => value.replace(/["\\]/g, "\\$&");
(globalThis as { CSS?: unknown }).CSS = css;

export interface TestView {
  view: EditorView;
  editor: Editor;
  /** The document as the app saves it, blocks as opened kept as written. */
  markdown(): string;
  /** Types `text` a character at a time, through the input rules. */
  type(text: string): void;
  /** Presses "Enter", "Shift+Tab", "Mod+b"…; true when the editor took it.
   *  `at` is the event's time in ms, where a handler reads it. */
  press(key: string, at?: number): boolean;
  /** An input method committing `committed`, typed in as `preedit`, in the
   *  order `engine` hands a composition to the page. */
  compose(
    committed: string,
    options?: { preedit?: string; engine?: Engine },
  ): Promise<void>;
  /** Pastes as the clipboard of another app would: its plain text and,
   *  given, its HTML. */
  paste(text: string, html?: string): void;
  /** The selected text, blocks joined with "\n". */
  selected(): string;
  /** The caret's block as text, "|" where the caret is. */
  caretLine(): string;
  /** The caret `offset` characters into the first text node holding
   *  `text`, or `length` characters from there selected; its position. */
  caretAt(text: string, offset?: number, length?: number): number;
  /** The selection from `anchor` to `head`, document positions. */
  select(anchor: number, head?: number): void;
  /** The caret at the end of the document. */
  caretAtEnd(): void;
}

/** The order an engine hands a composition's commit to the page in. */
export type Engine = "blink" | "webkit" | "webkit-late";
export const ENGINES: Engine[] = ["blink", "webkit", "webkit-late"];

const opened: Editor[] = [];

/** Destroys every editor openView made: for afterEach. */
export async function closeViews(): Promise<void> {
  await Promise.all(opened.splice(0).map((editor) => editor.destroy()));
}

/** `markdown` opened as a file is, the caret at its end. */
export async function openView(
  markdown = "",
  settings: Partial<Settings> = {},
  /** Another editor than the editor on its own (the app's, with all it adds). */
  make: (
    markdown: string,
    settings: Partial<Settings>,
  ) => Promise<Editor> = createTestEditor,
): Promise<TestView> {
  const editor = await make(markdown, settings);
  opened.push(editor);
  const view = editor.ctx.get(editorViewCtx);
  const source = editor.action((ctx) =>
    readSourceBlocks(ctx, markdown, view.state.doc),
  );
  const select = (from: number, to = from) =>
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, from, to),
      ),
    );
  const caretAtEnd = () =>
    view.dispatch(
      view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)),
    );
  caretAtEnd();

  return {
    view,
    editor,
    markdown: () =>
      editor
        .action((ctx) =>
          source
            ? writePreservingSource(ctx, source, view.state.doc)
            : ctx.get(serializerCtx)(view.state.doc),
        )
        .trim(),
    type(text) {
      for (const ch of text) {
        const { from, to } = view.state.selection;
        const handled = view.someProp("handleTextInput", (f) =>
          f(view, from, to, ch, () => view.state.tr.insertText(ch, from, to)),
        );
        if (!handled) view.dispatch(view.state.tr.insertText(ch, from, to));
      }
    },
    press(combo, at) {
      const parts = combo.split("+");
      const key = parts.pop()!;
      const mods = new Set(parts.map((part) => part.toLowerCase()));
      const event = new KeyboardEvent("keydown", {
        key,
        // The physical key, as a US keyboard has it: some handlers read it.
        code: /^[a-z]$/i.test(key)
          ? `Key${key.toUpperCase()}`
          : /^[0-9]$/.test(key)
            ? `Digit${key}`
            : key,
        bubbles: true,
        cancelable: true,
        shiftKey: mods.has("shift"),
        altKey: mods.has("alt"),
        // jsdom is no Mac: Mod is Ctrl.
        ctrlKey: mods.has("mod") || mods.has("ctrl"),
        metaKey: mods.has("meta"),
      });
      if (at !== undefined)
        Object.defineProperty(event, "timeStamp", { value: at });
      view.dom.dispatchEvent(event);
      if (event.defaultPrevented) return true;
      // A Backspace or Delete no handler took is the browser's own: one
      // character, or the selection.
      const { from, to, empty } = view.state.selection;
      const plain = !mods.has("mod") && !mods.has("alt");
      if (plain && (key === "Backspace" || key === "Delete")) {
        const [a, b] = !empty
          ? [from, to]
          : key === "Backspace"
            ? [from - 1, from]
            : [from, from + 1];
        view.dispatch(view.state.tr.delete(a, b));
      }
      return false;
    },
    // As each engine hands a composition to prosemirror-view:
    // compositionstart, the preedit typed in as it runs (no handleTextInput),
    // then the commit. Blink has the commit in before compositionend. WebKit
    // takes the preedit out (deleteCompositionText) and inserts the commit
    // (insertFromComposition): on macOS both before compositionend, in older
    // engines the insertion after it ("webkit-late"). prosemirror-view reads
    // the preedit's removal as far right as the same text around it allows,
    // as it does in WebKit.
    async compose(committed, options = {}) {
      const preedit = options.preedit ?? committed;
      const engine = options.engine ?? "blink";
      const fire = (event: Event) => view.dom.dispatchEvent(event);
      const insertCommit = () => {
        view.dispatch(view.state.tr.insertText(committed, from));
        fire(
          new InputEvent("input", {
            inputType: "insertFromComposition",
            data: committed,
            bubbles: true,
          }),
        );
      };
      fire(
        new CompositionEvent("compositionstart", { data: "", bubbles: true }),
      );
      expect(view.composing).toBe(true);
      const { from, to } = view.state.selection;
      view.dispatch(view.state.tr.insertText(preedit, from, to));
      if (engine === "blink") {
        if (preedit !== committed)
          view.dispatch(
            view.state.tr.insertText(committed, from, from + preedit.length),
          );
      } else {
        const { doc } = view.state;
        const end = doc.resolve(from).end();
        let at = from;
        while (
          at + preedit.length < end &&
          doc.textBetween(at, at + 1) ===
            doc.textBetween(at + preedit.length, at + preedit.length + 1)
        )
          at++;
        const tr = view.state.tr.delete(at, at + preedit.length);
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from)));
        fire(
          new InputEvent("input", {
            inputType: "deleteCompositionText",
            bubbles: true,
          }),
        );
        if (engine === "webkit") insertCommit();
      }
      const during = view.state.doc;
      fire(
        new CompositionEvent("compositionend", {
          data: committed,
          bubbles: true,
        }),
      );
      // Nothing touches the document before the commit is read in.
      expect(view.state.doc).toBe(during);
      await Promise.resolve();
      if (engine === "webkit-late") {
        expect(view.state.doc).toBe(during);
        insertCommit();
        await Promise.resolve();
      }
    },
    paste(text, html) {
      const data: Record<string, string> = { "text/plain": text };
      if (html !== undefined) data["text/html"] = html;
      // jsdom has neither ClipboardEvent nor DataTransfer: what ProseMirror
      // and the app's paste handlers read of them.
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: {
          types: Object.keys(data),
          files: [],
          items: [],
          getData: (type: string) => data[type] ?? "",
        },
      });
      view.dom.dispatchEvent(event);
    },
    caretLine() {
      // As it reads: without a span's delimiters or code's backticks.
      const { $head } = view.state.selection;
      const read = (from: number, to: number) =>
        textWithPositions(view.state.doc, from, to, " ").text;
      const before = read($head.start(), $head.pos);
      const after = read($head.pos, $head.end());
      return `${before}|${after}`;
    },
    selected() {
      const { from, to } = view.state.selection;
      return view.state.doc.textBetween(from, to, "\n");
    },
    caretAt(text, offset = 0, length = 0) {
      let at = -1;
      view.state.doc.descendants((node, pos) => {
        if (at < 0 && node.isText && node.text!.includes(text))
          at = pos + node.text!.indexOf(text) + offset;
        return at < 0;
      });
      if (at < 0) throw new Error(`no text "${text}" in the document`);
      select(at, at + length);
      return at;
    },
    select,
    caretAtEnd,
  };
}

/** An element's text as it shows: without the source a reveal hides while
 *  the caret is away (a link's address, code's backticks). */
export function shownTextOf(el: Element | null | undefined): string {
  if (!el) return "";
  const copy = el.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll(
    ".link-source-hidden, .wikilink-source-hidden, .math-source-hidden, .md-syntax-hidden",
  ))
    hidden.remove();
  return copy.textContent ?? "";
}

/** An element's words: without the source a reveal hides or, under the
 *  caret, shows (a span's delimiters, code's backticks). */
export function wordsOf(el: Element | null | undefined): string {
  if (!el) return "";
  const copy = el.cloneNode(true) as Element;
  for (const source of copy.querySelectorAll(
    ".link-source-hidden, .link-source-syntax, .wikilink-source-hidden, .math-source-hidden, .md-syntax-hidden",
  ))
    source.remove();
  return copy.textContent ?? "";
}

/** The TeX of an inline formula's element: its text without the
 *  delimiters it was written with. */
export function texOf(el: Element): string {
  const { open, close } = mathDelims((el as HTMLElement).dataset.delimiter);
  const text = el.textContent ?? "";
  return text.startsWith(open) && text.endsWith(close)
    ? text.slice(open.length, text.length - close.length)
    : text;
}

/**
 * A place in the textblock starting at `start`, given as tests write it:
 * an offset that counts each inline node as its words plus two, as if a
 * span's delimiters and code's backticks weren't in the document. At a
 * node's edge it is the place just inside its delimiters.
 */
export function posAtWords(
  doc: EditorView["state"]["doc"],
  start: number,
  offset: number,
): number {
  const block = doc.resolve(start).parent;
  const end = start + block.content.size;
  // Each delimiter's range, and whether it opens its node.
  const delims: { from: number; to: number; opens: boolean }[] = [];
  doc.nodesBetween(start, end, (node, pos) => {
    const inner = isSpan(node)
      ? innerRange(node, pos)
      : isCodeSpan(node)
        ? {
            from: pos + 1 + codeEnds(node.textContent).open,
            to: pos + node.nodeSize - 1 - codeEnds(node.textContent).close,
          }
        : null;
    if (inner)
      delims.push(
        { from: pos + 1, to: inner.from, opens: true },
        { from: inner.to, to: pos + node.nodeSize - 1, opens: false },
      );
    return true;
  });
  const hidden = (pos: number) =>
    delims.reduce(
      (sum, d) => sum + Math.max(0, Math.min(pos, d.to) - d.from),
      0,
    );
  for (let pos = start; pos <= end; pos++) {
    if (pos - start - hidden(pos) !== offset) continue;
    // Of a delimiter's places, the one beside the words.
    const inDelim = delims.some((d) =>
      d.opens ? pos >= d.from && pos < d.to : pos > d.from && pos <= d.to,
    );
    if (!inDelim) return pos;
  }
  throw new Error(`no place ${offset} in the block`);
}
