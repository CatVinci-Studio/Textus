import { InputRule } from "@milkdown/kit/prose/inputrules";
import {
  TextSelection,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import { $inputRule } from "@milkdown/kit/utils";
import { plainTextRun } from "./link-input-rule";

/**
 * Markup typed out becomes the node Textus reads it as from a file, or
 * saving would escape it (`<br>` as `\<br>`, `[^1]` as `\[^1]`).
 */

/** An HTML tag just closed; group 1 marks a link's `](<destination>`, left
 *  alone. The object replacement character is another inline node in the
 *  rule's view of the text. */
export const TYPED_TAG =
  /(\]\()?(<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>\n￼]*)?\/?>)$/;

/** A footnote reference just closed: `[^1]`, `[^note]`. Not a link's
 *  `[^x](url)`, which the link rule takes once its `)` goes in. */
export const TYPED_FOOTNOTE = /\[\^([^\]\s^￼]+)\]$/;

/** The tag as raw HTML, kept as written and drawn while the caret is away. */
export const htmlTagInputRule = $inputRule(
  () =>
    new InputRule(TYPED_TAG, (state, match, start, end) => {
      const html = state.schema.nodes.html;
      const $start = state.doc.resolve(start);
      if (
        !html ||
        match[1] ||
        !plainTextRun(state, start, end) ||
        $start.parent.type.spec.code
      )
        return null;
      return state.tr.replaceWith(
        start,
        end,
        html.create(null, state.schema.text(match[0])),
      );
    }),
);

/** `[^label]` at start..end as a footnote reference: the input rule's
 *  change, and link-settle's when the caret leaves one filled in out of
 *  order (the bracket closed for the writer, never typed). */
export function typedFootnote(
  state: EditorState,
  match: RegExpMatchArray,
  start: number,
  end: number,
): Transaction | null {
  const reference = state.schema.nodes.footnote_reference;
  const $start = state.doc.resolve(start);
  if (
    !reference ||
    !plainTextRun(state, start, end) ||
    $start.parent.type.spec.code
  )
    return null;
  return state.tr.replaceWith(
    start,
    end,
    reference.create({ label: match[1] }),
  );
}

/** The reference as a footnote reference, written back as `[^label]`. */
export const footnoteInputRule = $inputRule(
  () => new InputRule(TYPED_FOOTNOTE, typedFootnote),
);

/**
 * A paragraph of the document's own that begins with a reference and a
 * colon is that footnote's definition, as a file with `[^1]: note` reads:
 * the paragraph at `start` made one, its note what followed the colon, the
 * caret kept where it was in it.
 */
export function typedDefinition(
  state: EditorState,
  start: number,
): Transaction | null {
  const { footnote_definition: definition, paragraph } = state.schema.nodes;
  const $start = state.doc.resolve(start);
  const block = $start.parent;
  const first = block.firstChild;
  const second = block.maybeChild(1);
  if (
    !definition ||
    $start.depth !== 1 ||
    block.type !== paragraph ||
    first?.type.name !== "footnote_reference" ||
    !second?.isText ||
    !/^[:：]/.test(second.text!)
  )
    return null;
  // The reference, the colon and one space after it.
  const lead = first.nodeSize + (/^[:：] /.test(second.text!) ? 2 : 1);
  const note = paragraph.create(null, block.content.cut(lead));
  const from = $start.before();
  const tr = state.tr.replaceWith(
    from,
    from + block.nodeSize,
    definition.create({ label: first.attrs.label }, note),
  );
  const caret = Math.max(0, state.selection.from - $start.start() - lead);
  // Inside the definition and its paragraph.
  tr.setSelection(
    TextSelection.create(tr.doc, from + 2 + Math.min(caret, note.content.size)),
  );
  return tr;
}
