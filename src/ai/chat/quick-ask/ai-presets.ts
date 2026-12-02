import type { AgentMode } from "../../../prefs/settings-values";
import type { Strings } from "../../../i18n/strings";
import type { ContextMenuItem } from "../../../engine/controls/ContextMenu";

/** A one-click action on the selection: sent from Quick Ask as if typed. */
export interface AiPreset {
  /** The skill a writer would pick with `/` for it, used where installed
   *  (a built-in, or one from the market). */
  skill: string | null;
  /** The composer's mode it is sent in. */
  mode: AgentMode;
  /** What the writer would type, in the UI language. */
  text: string;
}

/** The editor menu's Textus AI actions, in order. */
const PRESETS = [
  {
    label: "aiPresetPolish",
    text: "aiPresetPolishAsk",
    skill: null,
    mode: "write",
  },
  {
    label: "aiPresetShorten",
    text: "aiPresetShortenAsk",
    skill: "tighten",
    mode: "write",
  },
  {
    label: "aiPresetExpand",
    text: "aiPresetExpandAsk",
    skill: "expand",
    mode: "write",
  },
  {
    label: "aiPresetProofread",
    text: "aiPresetProofreadAsk",
    skill: "proofread",
    mode: "review",
  },
  {
    label: "aiPresetSummarize",
    text: "aiPresetSummarizeAsk",
    skill: "summarize",
    mode: "write",
  },
  {
    label: "aiPresetTranslate",
    text: "aiPresetTranslateAsk",
    skill: "translate",
    mode: "write",
  },
] as const satisfies readonly {
  label: keyof Strings;
  text: keyof Strings;
  skill: string | null;
  mode: AgentMode;
}[];

/** The presets as menu items; picking one hands it to `send`. */
export function aiPresetItems(
  t: Strings,
  send: (preset: AiPreset) => void,
): ContextMenuItem[] {
  return PRESETS.map((p) => ({
    label: t[p.label],
    onSelect: () => send({ skill: p.skill, mode: p.mode, text: t[p.text] }),
  }));
}

/** The message a preset sends: its skill's `/name` first when that skill
 *  is installed, as the `/` menu would put it, else only the words. */
export function presetMessage(
  preset: AiPreset,
  skills: readonly { name: string }[],
): string {
  const skill = preset.skill;
  return skill && skills.some((s) => s.name === skill)
    ? `/${skill} ${preset.text}`
    : preset.text;
}
