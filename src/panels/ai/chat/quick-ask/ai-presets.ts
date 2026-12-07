import type { AgentMode } from "../../../../platform/prefs/settings-values";
import type { Settings } from "../../../../platform/prefs/settings-types";
import type { Strings } from "../../../../platform/i18n/strings";
import type { Lang } from "../../../../platform/i18n/langs";
import { fill } from "../../../../platform/i18n/fill";
import type { ContextMenuItem } from "../../../../ui/controls/ContextMenu";
import type { AiButtonIconName } from "../../../../ui/controls/icons";
import type { SkillListItem } from "../../../../platform/ipc";
import { pickerSkills } from "../skill-picker";
import { conventionsLanguageName } from "../../../settings/writing-conventions";
import { scopePhrase, type ButtonScope } from "./button-scope";

/** A one-click action: sent from Quick Ask or the panel as if typed. */
export interface AiPreset {
  /** The skill a writer would pick with `/` for it, used where installed
   *  (a built-in, or one from the market). */
  skill: string | null;
  /** The composer's mode it is sent in. */
  mode: AgentMode;
  /** What the writer would type, in the UI language. */
  text: string;
}

/** The Textus AI actions every writer starts with, in order. `id` is the
 *  skill it sends, so that skill's own switch is this button's. The web
 *  playground's AI keys its actions on them too (src/shell/playground/ai/). */
export const AI_PRESETS = [
  {
    id: "polish",
    label: "aiPresetPolish",
    text: "aiPresetPolishAsk",
    skill: null,
    mode: "write",
    icon: "polish",
  },
  {
    id: "tighten",
    label: "aiPresetShorten",
    text: "aiPresetShortenAsk",
    skill: "tighten",
    mode: "write",
    icon: "shorten",
  },
  {
    id: "expand",
    label: "aiPresetExpand",
    text: "aiPresetExpandAsk",
    skill: "expand",
    mode: "write",
    icon: "expand",
  },
  {
    id: "proofread",
    label: "aiPresetProofread",
    text: "aiPresetProofreadAsk",
    skill: "proofread",
    mode: "review",
    icon: "proofread",
  },
  {
    id: "summarize",
    label: "aiPresetSummarize",
    text: "aiPresetSummarizeAsk",
    skill: "summarize",
    mode: "write",
    icon: "summarize",
  },
  {
    id: "translate",
    label: "aiPresetTranslate",
    text: "aiPresetTranslateAsk",
    skill: "translate",
    mode: "write",
    icon: "translate",
    pickLanguage: true,
  },
] as const satisfies readonly {
  id: string;
  label: keyof Strings;
  text: keyof Strings;
  skill: string | null;
  mode: AgentMode;
  icon: AiButtonIconName;
  pickLanguage?: true;
}[];

const PRESET_IDS = new Set<string>(AI_PRESETS.map((p) => p.id));

/** At most this many buttons show: the grid's four rows of two. */
const MAX_AI_BUTTONS = 8;

/** A skill's button takes its category's icon. */
const CATEGORY_ICONS: Record<string, AiButtonIconName> = {
  write: "write",
  revise: "polish",
  check: "proofread",
  format: "format",
  create: "create",
};

/** One button, the same in the panel's grid, its chips and the editor's
 *  menu. */
export interface AiButton {
  id: string;
  label: string;
  icon: AiButtonIconName;
  skill: string | null;
  mode: AgentMode;
  /** What it asks, `{scope}` and `{lang}` still to fill. */
  ask: string;
  /** It asks for a language first, then remembers it. */
  pickLanguage: boolean;
}

/** The buttons in force: the presets not hidden, then the skills added,
 *  as `skills` lists them (one off or gone shows nothing). */
export function aiButtons(
  t: Strings,
  lang: Lang,
  settings: Pick<
    Settings,
    "aiButtonsHidden" | "aiButtonsAdded" | "aiTranslateTo"
  >,
  skills: readonly SkillListItem[],
): AiButton[] {
  const target = translateTarget(settings);
  const presets: AiButton[] = AI_PRESETS.filter(
    (p) => !settings.aiButtonsHidden.includes(p.id),
  ).map((p) => {
    const picks = "pickLanguage" in p;
    return {
      id: p.id,
      label:
        picks && target
          ? fill(t.aiPresetTranslateTo, { lang: languageName(lang, target) })
          : t[p.label],
      icon: p.icon,
      skill: p.skill,
      mode: p.mode,
      ask: t[p.text],
      pickLanguage: picks,
    };
  });
  const added = settings.aiButtonsAdded.flatMap((name): AiButton[] => {
    if (PRESET_IDS.has(name)) return [];
    const item = skills.find((s) => s.name === name && !s.off);
    const mode = item?.modes?.[0];
    if (!item || !mode) return [];
    const shown = pickerSkills([item], lang, mode)[0];
    return [
      {
        id: name,
        label: shown?.label ?? name,
        icon: CATEGORY_ICONS[item.category ?? ""] ?? "skill",
        skill: name,
        mode,
        ask: t.aiButtonSkillAsk,
        pickLanguage: false,
      },
    ];
  });
  return [...presets, ...added].slice(0, MAX_AI_BUTTONS);
}

/** The presets by id and name, for the switches that show them. */
export function presetChoices(t: Strings): { id: string; label: string }[] {
  return AI_PRESETS.map((p) => ({ id: p.id, label: t[p.label] }));
}

/** Whether another button may be switched on: fewer than the most shown. */
export function roomForAiButton(
  settings: Pick<Settings, "aiButtonsHidden" | "aiButtonsAdded">,
): boolean {
  const presets = AI_PRESETS.filter(
    (p) => !settings.aiButtonsHidden.includes(p.id),
  ).length;
  const added = settings.aiButtonsAdded.filter((id) => !PRESET_IDS.has(id));
  return presets + added.length < MAX_AI_BUTTONS;
}

/** Whether `id` (a preset's, or a skill's name) is a button now. */
export function isAiButton(
  settings: Pick<Settings, "aiButtonsHidden" | "aiButtonsAdded">,
  id: string,
): boolean {
  return PRESET_IDS.has(id)
    ? !settings.aiButtonsHidden.includes(id)
    : settings.aiButtonsAdded.includes(id);
}

/** The settings that make `id` a button or not: a preset is shown unless
 *  hidden; a skill is added at the end. */
export function setAiButton(
  settings: Pick<Settings, "aiButtonsHidden" | "aiButtonsAdded">,
  id: string,
  on: boolean,
): Partial<Settings> {
  const without = (list: string[]) => list.filter((x) => x !== id);
  if (PRESET_IDS.has(id))
    return {
      aiButtonsHidden: on
        ? without(settings.aiButtonsHidden)
        : [...without(settings.aiButtonsHidden), id],
    };
  return {
    aiButtonsAdded: on
      ? [...without(settings.aiButtonsAdded), id]
      : without(settings.aiButtonsAdded),
  };
}

/** The language Translate goes into: the one picked, else none yet. */
function translateTarget(
  settings: Pick<Settings, "aiTranslateTo">,
): string | null {
  return settings.aiTranslateTo || null;
}

// The tag a language is named by: Chinese by its script, not a region.
const NAME_TAGS: Partial<Record<string, string>> = { zh: "zh-Hans" };

/** A UI language's name in the UI language ("English", "简体中文"). */
export function languageName(ui: Lang, code: string): string {
  return conventionsLanguageName(ui, NAME_TAGS[code] ?? code);
}

/** What `button` sends on `scope`; Translate goes into the language picked,
 *  else the interface's. */
export function buttonPreset(
  button: AiButton,
  scope: ButtonScope,
  t: Strings,
  lang: Lang,
  translateTo: string,
): AiPreset {
  return {
    skill: button.skill,
    mode: button.mode,
    text: fill(button.ask, {
      scope: scopePhrase(t, scope),
      lang: languageName(lang, translateTo || lang),
    }),
  };
}

/** The buttons as the editor's menu items, on the selection; picking one
 *  hands it to `send`. */
export function aiPresetItems(
  buttons: readonly AiButton[],
  t: Strings,
  lang: Lang,
  translateTo: string,
  send: (preset: AiPreset) => void,
): ContextMenuItem[] {
  const scope: ButtonScope = { kind: "selection", chars: 0 };
  return buttons.map((b) => ({
    label: b.label,
    onSelect: () => send(buttonPreset(b, scope, t, lang, translateTo)),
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

/** The button a number key presses (1 the first), or null: none while
 *  the keys go to a text field, or past the last button. */
export function buttonAtKey(
  key: string,
  count: number,
  typing: boolean,
): number | null {
  if (typing || !/^[1-9]$/.test(key)) return null;
  const at = Number(key) - 1;
  return at < count ? at : null;
}
