import {
  AI_PRESETS,
  languageName,
} from "../../../panels/ai/chat/quick-ask/ai-presets";
import { LANGS, type Lang } from "../../../platform/i18n/langs";
import { parseUserMessage } from "../../../panels/ai/chat/user-message";
import type { Strings } from "../../../platform/i18n/strings";

/** What the playground's AI answers: the one-click actions, nothing else. */
export type PlaygroundAction =
  "polish" | "proofread" | "shorten" | "expand" | "summarize" | "translate";

type PresetLabel = (typeof AI_PRESETS)[number]["label"];

/** Each preset's action: a preset added to the shared list fails to
 *  compile here until the playground knows what to send for it. */
const PRESET_ACTIONS: Record<PresetLabel, PlaygroundAction> = {
  aiPresetPolish: "polish",
  aiPresetShorten: "shorten",
  aiPresetExpand: "expand",
  aiPresetProofread: "proofread",
  aiPresetSummarize: "summarize",
  aiPresetTranslate: "translate",
};

/** What a message sent in the playground asks for: an action on the selection
 *  (null: the whole document), a skill the playground can't run, or free chat. */
export type PlaygroundAsk =
  | {
      kind: "action";
      action: PlaygroundAction;
      selection: string | null;
      /** The language a translation was asked into, when the words name
       *  one. */
      to: Lang | null;
    }
  | { kind: "skill"; name: string }
  | { kind: "chat" };

const SKILL = /^\/([^\s/]+)(?:\s|$)/;

/** The preset's action for a `/skill` name: a preset's skill, or polish's
 *  own name, which has no skill of its own. */
function actionOfSkill(name: string): PlaygroundAction | null {
  const preset = AI_PRESETS.find((p) => p.skill === name);
  if (preset) return PRESET_ACTIONS[preset.label];
  return name === "polish" ? "polish" : null;
}

/** Whether `said` is the ask `template` with its `{slots}` filled, by
 *  anything. */
function saysAsk(template: string, said: string): boolean {
  const pattern = template
    .trim()
    .split(/\{\w+\}/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".+?");
  return new RegExp(`^${pattern}$`, "s").test(said);
}

/** The language `said` names, as the buttons name it in the UI language
 *  `ui`: the longest name found, so "Traditional Chinese" isn't "Chinese". */
function languageSaid(said: string, ui: Lang): Lang | null {
  let found: { code: Lang; name: string } | null = null;
  for (const code of LANGS) {
    const name = languageName(ui, code);
    if (said.includes(name) && name.length > (found?.name.length ?? 0))
      found = { code, name };
  }
  return found?.code ?? null;
}

/** The message as the playground reads it: a preset's words (as its button
 *  sends them, in the UI language `ui`, whose strings are `t`) or its
 *  skill's `/name` make an action. */
export function playgroundAsk(
  message: string,
  t: Strings,
  ui: Lang,
): PlaygroundAsk {
  const { body, selection } = parseUserMessage(message);
  const said = body.trim();
  const act = (action: PlaygroundAction): PlaygroundAsk => ({
    kind: "action",
    action,
    selection,
    to: action === "translate" ? languageSaid(said, ui) : null,
  });
  const skill = SKILL.exec(body);
  if (skill) {
    const action = actionOfSkill(skill[1]);
    return action ? act(action) : { kind: "skill", name: skill[1] };
  }
  const preset = AI_PRESETS.find((p) => saysAsk(t[p.text], said));
  return preset ? act(PRESET_ACTIONS[preset.label]) : { kind: "chat" };
}
