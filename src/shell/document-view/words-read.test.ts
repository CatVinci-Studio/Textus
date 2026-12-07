// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { closeViews, openView } from "../../editor/editor-view-kit";
import {
  fromLegacyPos,
  wordsBetween,
  wordsOfNode,
} from "../../editor/text-positions";
import { textOffsetToDocPos } from "../../panels/ai/doc-text";
import { locatePlainText } from "../../panels/ai/revision/text-locate";
import { checkedText } from "../../panels/ai/writing/grammar-check-plugin";
import { selectionText } from "../../panels/plugins/contributions/editor-text";
import { documentFacts } from "./document-facts";

afterEach(closeViews);

// Bold, inline code and a formula hold their delimiters as text in the
// document. What counts, checks, finds or hands over the document's words
// reads them without those.
const SOURCE = "a **bold** and `code` and $x^2$ end";
const WORDS = "a bold and code and x^2 end";

describe("the document's words, read without the delimiters its nodes hold", () => {
  it("wordsBetween reads a range as it reads on the page", async () => {
    const { view } = await openView(SOURCE);
    const { doc } = view.state;
    expect(doc.textContent).toBe(SOURCE);
    expect(wordsOfNode(doc)).toBe(WORDS);
    expect(wordsBetween(doc, 0, doc.content.size, "\n")).toBe(WORDS);
  });

  it("the word count counts the words alone", async () => {
    const plain = await openView(WORDS.replace("x^2", "x2"));
    const marked = await openView(SOURCE.replace("x^2", "x2"));
    expect(documentFacts(marked.view.state).units).toEqual(
      documentFacts(plain.view.state).units,
    );
  });

  it("a passage the assistant quotes is found across bold and code", async () => {
    const { view } = await openView(SOURCE);
    const { doc } = view.state;
    const found = locatePlainText(
      doc,
      1,
      doc.content.size - 1,
      "bold and code",
    );
    expect(found).not.toBeNull();
    expect(wordsBetween(doc, found!.from, found!.to)).toBe("bold and code");
  });

  it("the grammar check reads the words, and its offsets land on them", async () => {
    const { view } = await openView(SOURCE);
    const para = view.state.doc.firstChild!;
    expect(checkedText(para)).toBe(WORDS);
    const from = textOffsetToDocPos(para, 1, WORDS.indexOf("and"));
    const to = textOffsetToDocPos(para, 1, WORDS.indexOf("and") + 3);
    expect(wordsBetween(view.state.doc, from!, to!)).toBe("and");
    // The end of bold's words is inside the bold, before its stars.
    const end = textOffsetToDocPos(para, 1, WORDS.indexOf("bold") + 4)!;
    expect(view.state.doc.resolve(end).parent.type.name).toBe("md_span");
  });

  it("a plugin is handed the selection's words", async () => {
    const t = await openView(SOURCE);
    t.select(1, t.view.state.doc.content.size - 1);
    expect(selectionText(t.view.state)).toBe(WORDS);
  });
});

describe("a caret position kept by a version before 1.5.0", () => {
  // Then the nodes held their words alone: "a ", bold "bold" (its words
  // from 4), " and ", code "code" (from 15), " and ", a formula "x^2"
  // (from 26), " end".
  const then = (pos: number, doc: string) =>
    openView(doc).then(({ view }) => {
      const at = fromLegacyPos(view.state.doc, pos);
      return `${wordsBetween(view.state.doc, 0, at)}|${wordsBetween(view.state.doc, at, view.state.doc.content.size)}`;
    });

  it("lands on the same character, past the delimiters before it", async () => {
    expect(await then(2, SOURCE)).toBe("a| bold and code and x^2 end");
    expect(await then(6, SOURCE)).toBe("a bo|ld and code and x^2 end");
    expect(await then(11, SOURCE)).toBe("a bold a|nd code and x^2 end");
    expect(await then(17, SOURCE)).toBe("a bold and co|de and x^2 end");
    expect(await then(28, SOURCE)).toBe("a bold and code and x^|2 end");
    expect(await then(33, SOURCE)).toBe("a bold and code and x^2 en|d");
  });

  it("at a node's edge stays beside its words, inside it", async () => {
    const { view } = await openView(SOURCE);
    const start = fromLegacyPos(view.state.doc, 4);
    const end = fromLegacyPos(view.state.doc, 8);
    expect(view.state.doc.textBetween(start, end)).toBe("bold");
  });
});
