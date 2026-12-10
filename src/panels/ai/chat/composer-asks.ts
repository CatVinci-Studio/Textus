import type { AiPreset } from "./quick-ask/ai-presets";

/**
 * What is asked into an AI composer from elsewhere: the composer on screen
 * takes it when it is up, the ask waiting for it while its panel opens.
 */

interface Taker<T> {
  take: (asked: T) => void;
  /** On screen: an AI tab kept loaded behind another isn't asked. */
  shown: () => boolean;
}

function askChannel<T>() {
  let waiting: { asked: T; taken: () => void } | null = null;
  const takers: Taker<T>[] = [];

  /** Resolves once a composer has it: at once, or when the panel being
   *  opened for it is up. */
  function ask(asked: T): Promise<void> {
    const taker = [...takers].reverse().find((t) => t.shown()) ?? takers.at(-1);
    if (taker) {
      taker.take(asked);
      return Promise.resolve();
    }
    // An ask still waiting gives way to this one.
    waiting?.taken();
    return new Promise((taken) => (waiting = { asked, taken }));
  }

  /** For a composer: `take` gets each ask, one waiting first. */
  function take(
    take: (asked: T) => void,
    shown: () => boolean = () => true,
  ): () => void {
    const taker = { take, shown };
    takers.push(taker);
    if (waiting !== null) {
      const { asked, taken } = waiting;
      waiting = null;
      take(asked);
      taken();
    }
    return () => {
      const at = takers.indexOf(taker);
      if (at >= 0) takers.splice(at, 1);
    };
  }

  return { ask, take };
}

/** Text put in the conversation's box ("Ask about it", a plugin's "Edit
 *  with AI"), for the writer to send. */
const composerAsks = askChannel<string>();
export const askInComposer = composerAsks.ask;
export const takeComposerAsks = composerAsks.take;

/** A one-click action on the selection, sent at once from Quick Ask. */
const presetAsks = askChannel<AiPreset>();
export const sendPresetInQuickAsk = presetAsks.ask;
export const takeQuickAskPresets = presetAsks.take;
