// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorView } from "@milkdown/kit/prose/view";
import {
  closeViews,
  ENGINES,
  openView,
  type Engine,
  type TestView,
} from "../editor-view-kit";
import { LEAVE } from "./rule";
import { RULE_CASES } from "./cases/each-rule";
import type { TypingCase } from "./typing-case";
import { TYPING_CASES } from "./typing-cases";
import { TYPING_RULES } from "./typing-rules";

afterEach(async () => {
  vi.restoreAllMocks();
  await closeViews();
});

/** The system swapping the first straight quote for `curly`, as macOS's
 *  smart quotes do: a beforeinput the page may refuse. */
function replaceQuote(t: TestView, curly: string): void {
  const straight = curly === "“" || curly === "”" ? '"' : "'";
  const walker = document.createTreeWalker(t.view.dom, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node && !node.textContent!.includes(straight))
    node = walker.nextNode();
  if (!node) throw new Error(`no ${straight} in the document`);
  const at = node.textContent!.indexOf(straight);
  const event = new InputEvent("beforeinput", {
    inputType: "insertReplacementText",
    data: curly,
    bubbles: true,
    cancelable: true,
  });
  // jsdom has no target ranges: the one the engine would name.
  event.getTargetRanges = () => [
    new StaticRange({
      startContainer: node,
      startOffset: at,
      endContainer: node,
      endOffset: at + 1,
    }),
  ];
  t.view.dom.dispatchEvent(event);
  if (event.defaultPrevented) return;
  const pos = t.view.posAtDOM(node, at);
  t.view.dispatch(t.view.state.tr.insertText(curly, pos, pos + 1));
}

/** Types `text` as an engine that reads the caret `misread` positions
 *  off hands it over (WebKit, at an inline element's edge). */
function typeMisread(t: TestView, text: string, misread: number): void {
  const { view } = t;
  for (const ch of text) {
    const at = view.state.selection.from + misread;
    const handled = view.someProp("handleTextInput", (f) =>
      f(view, at, at, ch, () => view.state.tr.insertText(ch, at)),
    );
    if (!handled) view.dispatch(view.state.tr.insertText(ch, at));
  }
}

/** A key in braces (typing-case.ts), or a character typed: a brace that
 *  names no key is typed as it is. */
const KEYS =
  /\{(Enter|Backspace|Shift|wait|left|right|(?:Shift|Mod)\+Enter|(?:ime|composing|replace):[^}]*)\}|([\s\S])/gu;

/** Plays a case's keys, an input method's in `engine`'s order. */
async function play(t: TestView, c: TypingCase, engine: Engine): Promise<void> {
  // The time on each key: 10 ms apart, "{wait}" half a second.
  let now = 1000;
  for (const [, key, plain] of c.keys.matchAll(KEYS)) {
    now += 10;
    if (plain && c.misread) typeMisread(t, plain, c.misread);
    else if (plain) t.type(plain);
    else if (key.startsWith("ime:")) {
      const [preedit, committed = preedit] = key.slice(4).split("=>");
      await t.compose(committed, { preedit, engine });
    } else if (key.startsWith("composing:"))
      t.view.dom.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: key.slice(10),
          isComposing: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    else if (key.startsWith("replace:")) replaceQuote(t, key.slice(8));
    else if (key === "wait") now += 500;
    else if (key === "left" || key === "right")
      t.select(t.view.state.selection.from + (key === "left" ? -1 : 1));
    else {
      // prosemirror-view takes jsdom for Safari, where it drops the first
      // key within half a second of a composition's end: the key comes
      // later than that. The field is its own, set to what it resets it to.
      const input = (t.view as { input?: { compositionEndedAt?: number } })
        .input;
      if (input?.compositionEndedAt !== undefined)
        input.compositionEndedAt = -2e8;
      t.press(key, now);
    }
  }
}

/** Runs a case: the rules that decided a key in it, and what came of it. */
async function run(c: TypingCase, engine: Engine) {
  const decided: string[] = [];
  for (const rule of TYPING_RULES) {
    const original = rule.run as (input: { view: EditorView }) => unknown;
    vi.spyOn(rule, "run").mockImplementation(((input: { view: EditorView }) => {
      const before = input.view.state.doc;
      const outcome = original(input);
      // A rule decides by taking the key, by leaving it to the next group,
      // or by changing the text and passing the key on. A composition's
      // rules answer nothing: each one asked has its say.
      if (
        outcome === true ||
        outcome === LEAVE ||
        outcome === undefined ||
        input.view.state.doc !== before
      )
        decided.push(rule.name);
      return outcome;
    }) as never);
  }
  // No ghost text: a suggestion landing mid-flow would move the caret.
  const t = await openView(c.from, { enableCompletion: false, ...c.settings });
  if (c.select !== undefined) t.caretAt(c.select, 0, c.select.length);
  else if (c.after !== undefined) t.caretAt(c.after, c.after.length);
  else if (c.before !== undefined) t.caretAt(c.before);
  await play(t, c, engine);
  return {
    decided,
    markdown: t.markdown(),
    caret: t.caretLine(),
    selected: t.selected(),
  };
}

/** Each case once; one with an input method in it, once in each engine's
 *  order of handing the commit over. */
const RUNS = TYPING_CASES.flatMap((c) =>
  (c.keys.includes("{ime:") ? ENGINES : ENGINES.slice(0, 1)).map((engine) => ({
    c,
    engine,
    title: `${c.why ?? c.rule}: ${JSON.stringify(c.from)} + ${c.keys}${c.keys.includes("{ime:") ? ` (${engine})` : ""}`,
  })),
);

describe("the typing table", () => {
  it.each(RUNS)("$title", async ({ c, engine }) => {
    const { decided, markdown, caret, selected } = await run(c, engine);
    if (process.env.EXPLORE)
      console.log(
        "CASE " +
          JSON.stringify({
            why: c.why,
            keys: c.keys,
            engine,
            markdown,
            caret,
            decided,
          }),
      );
    // A case of cases/each-rule.ts is one its rule decides; another may be
    // of a rule that rightly leaves the key alone.
    if (RULE_CASES.includes(c)) expect(decided).toContain(c.rule);
    else expect(TYPING_RULES.map((rule) => rule.name)).toContain(c.rule);
    expect(markdown).toBe(c.to);
    if (c.caret !== undefined) expect(caret).toBe(c.caret);
    if (c.selected !== undefined) expect(selected).toBe(c.selected);
  });

  it("has a case for every rule", () => {
    const covered = new Set(RULE_CASES.map((c) => c.rule));
    expect(
      TYPING_RULES.map((rule) => rule.name).filter(
        (name) => !covered.has(name),
      ),
    ).toEqual([]);
  });

  it("names each rule once, and says when it applies and what comes of it", () => {
    const names = TYPING_RULES.map((rule) => rule.name);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
    for (const rule of TYPING_RULES) {
      expect(rule.when, rule.name).not.toBe("");
      expect(rule.becomes, rule.name).not.toBe("");
    }
  });
});
