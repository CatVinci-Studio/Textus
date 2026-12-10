// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { closeViews, openView, type TestView } from "../editor-view-kit";
import { isInlineMath, mathValue } from "./math-source";

afterEach(closeViews);

/** Each inline formula as "source=TeX". */
function formulas(t: TestView): string[] {
  const out: string[] = [];
  t.view.state.doc.descendants((node) => {
    if (isInlineMath(node)) out.push(`${node.textContent}=${mathValue(node)}`);
  });
  return out;
}

/** The paragraph's children: text as it is, a formula in ⟨⟩. */
function line(t: TestView): string {
  let out = "";
  t.view.state.doc.firstChild!.forEach((node) => {
    out += isInlineMath(node) ? `⟨${node.textContent}⟩` : (node.text ?? "");
  });
  return out;
}

describe("an inline formula holds its source", () => {
  it("is read with the delimiters it was written with, and saved the same", async () => {
    const source = "a $x^2$ b \\(y\\) c $$z$$ d";
    const t = await openView(source);
    expect(formulas(t)).toEqual(["$x^2$=x^2", "\\(y\\)=y", "$$z$$=z"]);
    expect(t.markdown()).toBe(source);
  });

  it("typed dollars open a pair, take the TeX, and close it", async () => {
    const t = await openView("");
    t.type("a $");
    expect(line(t)).toBe("a ⟨$$⟩");
    t.type("x^2");
    expect(line(t)).toBe("a ⟨$x^2$⟩");
    t.type("$");
    t.type(" b");
    expect(line(t)).toBe("a ⟨$x^2$⟩ b");
    expect(t.markdown()).toBe("a $x^2$ b");
  });

  it("text typed before its opening dollar or after its closing one moves out", async () => {
    const t = await openView("a $x$ b");
    const at = t.caretAt("$x$");
    t.view.dispatch(t.view.state.tr.insertText("y", at));
    expect(line(t)).toBe("a y⟨$x$⟩ b");
    t.view.dispatch(t.view.state.tr.insertText("z", at + 1 + 3));
    expect(line(t)).toBe("a y⟨$x$⟩z b");
    expect(t.markdown()).toBe("a y$x$z b");
  });

  it("Backspace after it takes its closing dollar: the rest is text", async () => {
    const t = await openView("a $x$");
    t.caretAtEnd();
    t.press("Backspace");
    expect(line(t)).toBe("a $x");
    // Typed again, it is a formula again.
    t.type("$");
    expect(line(t)).toBe("a ⟨$x$⟩");
  });

  it("Backspace in an empty pair takes the pair", async () => {
    const t = await openView("");
    t.type("a $");
    t.press("Backspace");
    expect(line(t)).toBe("a ");
  });

  it("all its TeX selected and deleted leaves the pair, the caret in it", async () => {
    const t = await openView("a $x^2$ b");
    t.caretAt("$x^2$", 1, 3);
    t.press("Backspace");
    expect(line(t)).toBe("a ⟨$$⟩ b");
    t.type("y");
    expect(line(t)).toBe("a ⟨$y$⟩ b");
  });

  it("deleted from inside it to past its end, it is still a formula", async () => {
    const t = await openView("a $xyz$ bc");
    const at = t.caretAt("$xyz$", 2);
    // From after "x" to after " b".
    t.select(at, at + 2 + 1 + 1 + 2);
    t.press("Backspace");
    expect(line(t)).toBe("a ⟨$x$⟩c");
  });

  it("a space after a price gives the dollar back as text", async () => {
    const t = await openView("");
    t.type("costs $5 now");
    expect(formulas(t)).toEqual([]);
    expect(t.view.state.doc.textContent).toBe("costs $5 now");
  });

  it("is found, and copied as text, without its dollars", async () => {
    const t = await openView("a $x^2$ b");
    expect(t.caretLine()).toBe("a x^2 b|");
  });
});
