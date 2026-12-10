import { Plugin } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import { modIsMeta } from "../../platform/os";
import {
  linkOnLeavingItsParen,
  pairsKey,
  pairsState,
  type Pair,
} from "./bracket-pairs";
import { fenceDecoration } from "./mark-rules";
import {
  LEAVE,
  type Held,
  type TypingGroup,
  type TypingOptions,
  type TypingRule,
} from "./rule";
import { TYPING_GROUPS } from "./typing-rules";

type Kind = TypingRule["on"];
type TextRule = Extract<TypingRule, { on: "text" }>;
type KeyRule = Extract<TypingRule, { on: "Enter" | "Backspace" }>;
type ComposeRule = Extract<TypingRule, { on: "compose" | "commit" }>;
type ReplaceRule = Extract<TypingRule, { on: "replacement" }>;

/** What is held with `event`'s key, as a rule names it; null for what no
 *  rule names (Alt, the other platform's modifier, Shift with Mod). */
function heldWith(event: KeyboardEvent): Held | null {
  const mac = modIsMeta();
  const mod = mac ? event.metaKey : event.ctrlKey;
  const other = mac ? event.ctrlKey : event.metaKey;
  if (event.altKey || other || (event.shiftKey && mod)) return null;
  return event.shiftKey ? "shift" : mod ? "mod" : "none";
}

/**
 * The runner of the typing table (typing-rules.ts): a character typed,
 * Enter, Backspace, an input method's composition and the system's own
 * replacement each ask the table's rules for that key, in its order. It is
 * in the editor once for each stage of the table, where that stage's keys
 * are read. `writing` off (a read-only preview), only the groups that read
 * without writing are asked.
 */
export const createTypingPlugin = (
  stage: TypingGroup["stage"],
  options: TypingOptions & { writing: boolean },
) =>
  $prose(() => {
    const groups = TYPING_GROUPS.filter(
      (group) => group.stage === stage && (options.writing || !group.writing),
    );
    /** The rules for `on`, each group's together. */
    const rulesFor = <R extends TypingRule>(on: Kind): R[][] =>
      groups.map((group) =>
        group.rules.filter((rule): rule is R => rule.on === on),
      );
    const text = rulesFor<TextRule>("text");
    const keys = {
      Enter: rulesFor<KeyRule>("Enter"),
      Backspace: rulesFor<KeyRule>("Backspace"),
    };
    const compose = rulesFor<ComposeRule>("compose").flat();
    const commit = rulesFor<ComposeRule>("commit").flat();
    const replacement = rulesFor<ReplaceRule>("replacement").flat();

    /** Asks each group's rules in turn until one takes the key; a rule
     *  that leaves ends its group's turn. */
    const ask = <R>(byGroup: R[][], run: (rule: R) => unknown): boolean => {
      for (const rules of byGroup)
        for (const rule of rules) {
          const outcome = run(rule);
          if (outcome === true) return true;
          if (outcome === LEAVE) break;
        }
      return false;
    };

    const composed = (view: EditorView, rules: ComposeRule[], data: string) => {
      for (const rule of rules) rule.run({ view, text: data, options });
      return false;
    };

    let shiftDownAt = -Infinity;
    const handleKeyDown = (view: EditorView, event: KeyboardEvent) => {
      if (event.key === "Shift" && !event.repeat) shiftDownAt = event.timeStamp;
      if (event.key !== "Enter" && event.key !== "Backspace") return false;
      const held = heldWith(event);
      const sinceShift = event.timeStamp - shiftDownAt;
      return ask(keys[event.key], (rule) =>
        rule.held && rule.held !== held
          ? false
          : rule.run({ view, event, sinceShift, options }),
      );
    };
    if (stage === "block") return new Plugin({ props: { handleKeyDown } });

    return new Plugin<Pair[]>({
      key: pairsKey,
      state: pairsState,
      appendTransaction: linkOnLeavingItsParen,
      props: {
        handleTextInput(view, from, to, typed) {
          // Dispatching mid-composition aborts the preedit; the commit
          // rules take over once it ends.
          if (view.composing) return false;
          return ask(text, (rule) =>
            rule.run({ view, from, to, text: typed, options }),
          );
        },
        handleKeyDown,
        handleDOMEvents: {
          beforeinput: (view, event) =>
            replacement.some((rule) => rule.run({ view, event, options })),
          compositionstart: (view) => composed(view, compose, ""),
          compositionend: (view, event) =>
            composed(view, commit, event.data ?? ""),
        },
        decorations: fenceDecoration,
      },
    });
  });
