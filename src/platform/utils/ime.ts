type KeyLike = KeyboardEvent | InputEvent;

/**
 * Whether a key or input event belongs to an input method's composition,
 * the one test every key handler asks. WebKit fires the confirming keydown
 * after compositionend with isComposing false but keyCode 229; Chromium
 * names the key an input method takes "Process"; an editor view knows its
 * own composition before the event says so. React's events carry the
 * native one.
 */
export function isImeKey(
  event: KeyLike | { nativeEvent: KeyLike },
  view?: { composing: boolean },
): boolean {
  const native = "nativeEvent" in event ? event.nativeEvent : event;
  if (view?.composing) return true;
  // eslint-disable-next-line no-restricted-syntax -- the one place that reads it
  if (native.isComposing) return true;
  return (
    native instanceof KeyboardEvent &&
    // eslint-disable-next-line no-restricted-syntax -- the one place that reads it
    (native.keyCode === 229 || native.key === "Process")
  );
}

/**
 * The page's input method composition, and the one answer to "has its
 * commit been read in". Blink has the commit in the page when compositionend
 * fires. WebKit deletes the preedit (deleteCompositionText) and inserts the
 * commit (insertFromComposition), on macOS before compositionend, in older
 * engines after it. An editor reads a change when its microtasks run, so the
 * composition has settled at the first microtask after compositionend, or
 * after an insertion that comes after it.
 */
type Phase = "idle" | "composing" | "ending";
let phase: Phase = "idle";
/** WebKit took the preedit out and has not put the commit in yet: it comes
 *  after compositionend. */
let commitFollows = false;

/** What waits for the settle: repairs (text moved to where the writer
 *  typed it) before what reacts to the text. */
export type SettleStage = "repair" | "react";
const waiting: Record<SettleStage, (() => void)[]> = { repair: [], react: [] };

function settle(): void {
  if (phase !== "ending") return;
  phase = "idle";
  const run = [...waiting.repair, ...waiting.react];
  waiting.repair = [];
  waiting.react = [];
  for (const then of run) then();
}

function settleSoon(): void {
  queueMicrotask(settle);
}

if (typeof window !== "undefined") {
  const on = window.addEventListener.bind(window);
  on(
    "compositionstart",
    () => {
      settle();
      phase = "composing";
      commitFollows = false;
    },
    true,
  );
  // Capture: what a handler queues at compositionend waits for the settle.
  on("compositionend", () => (phase = "ending"), true);
  // Bubble: after the editor's own compositionend has queued its read.
  on("compositionend", (event) => {
    if (phase !== "ending") return;
    if (!commitFollows || !event.data) settleSoon();
  });
  on(
    "input",
    (event) => {
      const { inputType } = event as InputEvent;
      if (phase !== "composing") return;
      if (inputType === "deleteCompositionText") commitFollows = true;
      if (inputType === "insertFromComposition") commitFollows = false;
    },
    true,
  );
  on("input", () => {
    if (phase === "ending") settleSoon();
  });
  // The writer's next act settles a commit whose insertion never came; the
  // input method's own confirming key (229, after compositionend) is not one.
  on(
    "keydown",
    (event) => {
      if (!isImeKey(event)) settle();
    },
    true,
  );
  on("pointerdown", settle, true);
  // A composition whose end never came (its editor gone, the window left)
  // ends with the focus: else a heading key would wait for it forever. What
  // waited on it goes too: it was for where the writer was, not for the
  // next composition, somewhere else.
  const lost = () => {
    if (phase === "ending") return settle();
    phase = "idle";
    waiting.repair = [];
    waiting.react = [];
  };
  on("blur", lost);
  on("focusout", lost, true);
  document.addEventListener("visibilitychange", lost);
}

/**
 * Runs `then` once no input method composition is open and the last one's
 * commit has been read in: at once, or at the settle. A block changed under
 * an open composition (Windows hands Ctrl+3 to the page mid-pinyin) doubled
 * the text; a bracket paired before WebKit inserted the commit doubled it.
 */
export function afterComposition(
  then: () => void,
  stage: SettleStage = "react",
): void {
  if (phase === "idle") then();
  else waiting[stage].push(then);
}
