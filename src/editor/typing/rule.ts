import type { EditorView } from "@milkdown/kit/prose/view";
import type { SingleTildeMode } from "../../platform/prefs/settings-values";

/**
 * A typing rule: one line of the typing table (typing-rules.ts). It says in
 * what situation, on what key, the text becomes what - `when` and `becomes`
 * for the reader, `run` for the editor. Every rule has cases in
 * typing-cases.ts: Markdown in, keys, Markdown out.
 */

/** What the rules read of Settings, as it is when a key is pressed. */
export interface TypingOptions {
  /** A typed "*" or "`" comes with its closing mark. */
  autoCloseMarks: () => boolean;
  /** A typed bracket or quote comes with its partner. */
  autoCloseBrackets: () => boolean;
  /** What `~text~` reads as. */
  singleTilde: () => SingleTildeMode;
  /** Enter on a code block's empty last line leaves it. */
  codeEnterTwiceLeaves: () => boolean;
}

/** A character typed: where it replaces `from`..`to`. */
export interface Typed {
  view: EditorView;
  from: number;
  to: number;
  text: string;
  options: TypingOptions;
}

/** A key pressed (Enter, Backspace). */
export interface Pressed {
  view: EditorView;
  event: KeyboardEvent;
  /** How long ago Shift went down, in ms. */
  sinceShift: number;
  options: TypingOptions;
}

/** An input method's composition began, or ended with `text` committed.
 *  At its end the text may not be in the document yet (WebKit): a rule
 *  waits for it with afterComposition. */
interface Composed {
  view: EditorView;
  /** The text committed; "" as the composition begins. */
  text: string;
  options: TypingOptions;
}

/** The system replacing typed text of its own accord (a smart quote). */
interface Replaced {
  view: EditorView;
  event: InputEvent;
  options: TypingOptions;
}

/**
 * What a rule did: `true`, it took the key (no later rule sees it);
 * `false`, the situation isn't its own (the next rule is asked); `LEAVE`,
 * the key is none of its group's (the next group is asked) - what a group's
 * rules decide together once, not each again.
 */
export const LEAVE = "leave";
type Outcome = boolean | typeof LEAVE;

export type Held = "none" | "shift" | "mod";

interface Described {
  /** The rule's name, as a case names it. */
  name: string;
  /** In what situation. */
  when: string;
  /** What the text becomes. */
  becomes: string;
}

export type TypingRule = Described &
  (
    | { on: "text"; run: (typed: Typed) => Outcome }
    | {
        on: "Enter" | "Backspace";
        /** Asked only with these held: nothing, Shift, or Mod (Cmd on a
         *  Mac, Ctrl elsewhere). Without it the rule reads the event. */
        held?: Held;
        run: (pressed: Pressed) => Outcome;
      }
    | { on: "compose" | "commit"; run: (composed: Composed) => void }
    | { on: "replacement"; run: (replaced: Replaced) => boolean }
  );

/**
 * The rules of one kind of text (marks, brackets, formulas, task boxes,
 * blocks), in the order they are asked.
 */
export interface TypingGroup {
  name: string;
  /** When its rules are asked: with the keys of the text itself, or after
   *  them with the keys of blocks (editor-core-input.ts). */
  stage: "inline" | "block";
  /** Only where the document can be written (not a read-only preview). */
  writing: boolean;
  rules: TypingRule[];
}
