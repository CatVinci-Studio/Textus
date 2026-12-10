import type { ReactNode, RefObject } from "react";
import type { ChatAttachment, ThinkingLevel } from "../types";
import { resolveStrings } from "../../../platform/i18n/strings";
import { pickerLabels, type PickerLabels } from "./ComposerPicker";
import type {
  AgentMode,
  PanelMode,
} from "../../../platform/prefs/SettingsContext";
import type { AiPreset } from "./quick-ask/ai-presets";

// What ChatComposer is given, apart from the component so the hooks and
// windows that only pass these along needn't import it.

/** What ChatBody may do to the composer. */
export interface ChatComposerHandle {
  /** Puts `text` in the box, before what is there, and focuses it. */
  restore: (text: string) => void;
  /** Whether the box is on screen: its tab in front. */
  shown: () => boolean;
  /** Sends a one-click action as if it were typed. */
  sendPreset: (preset: AiPreset) => void;
}

export interface ChatComposerLabels {
  /** After a suggestion in the empty box: the key that takes it. */
  suggestionTab: string;
  /** Accessible name of the suggested next messages' buttons, as a group. */
  followUps: string;
  /** Accessible name of the selection chip's remove button. */
  dropSelection: string;
  /** The docked Quick Ask's context line when nothing is selected. */
  atCursor: string;
  placeholder: string;
  /** The box in Research mode, where the message is a paper's topic. */
  researchPlaceholder: string;
  send: string;
  /** Send button's label while a request is in flight - clicking it then
   *  stops the request instead of sending. */
  stop: string;
  /** Tooltip of the "+" attach-file button. */
  attachFile: string;
  /** The selection chip's text for a selection of `n` characters. */
  selectedChars: (n: number) => string;
  /** The chip of a selection that is one picture. */
  selectedPicture: string;
  /** Tooltip of the chip: a click scrolls the passage into view. */
  showSelection: string;
  /** Suffix on an attachment chip whose text was cut at the extraction cap. */
  attachmentTruncated: string;
  /** Shown when an image is attached but the active provider has no vision. */
  attachmentNoVision: string;
  /** Each mode's name, and one line on what it does under it in the
   *  picker (src/panels/ai/modes.ts). */
  modes: Record<PanelMode, { label: string; hint: string }>;
  /** Accessible name of the phone's segmented mode control, and the
   *  picker's heading over the modes. */
  modeLabel: string;
  /** The picker's heading over the models. */
  modelLabel: string;
  /** Accessible name of the picker: the mode and the model. */
  modeAndModelLabel: string;
  webSearch: string;
  deepThinking: string;
  /** Deep thinking's tooltip: what turning it on does. */
  deepThinkingHint: string;
  /** A toggle's tooltip while it is on: "{label}" and how to turn it off. */
  toggleOnHint: string;
  /** The Web search button's tooltip when nothing can search: the model
   *  can't, and no search service is set up. */
  webSearchNeedsService: string;
  /** The `/` and `@` pickers' words; English when left out. */
  picker?: PickerLabels;
}

/** What the selection chip tells the document: whether it shows (the
 *  selection rides with the next message) and whether the pointer is on
 *  it. */
export interface SelectionChip {
  shown: boolean;
  hot: boolean;
}

/** The chip's link to the passage it stands for, kept highlighted in the
 *  document while the chip shows. */
export interface SelectionChipHandlers {
  onChange: (chip: SelectionChip) => void;
  /** The chip was clicked: bring the passage into view. */
  onReveal: () => void;
}

let englishPicker: PickerLabels | null = null;
export function defaultPickerLabels(): PickerLabels {
  englishPicker ??= pickerLabels(resolveStrings("en"), "en");
  return englishPicker;
}

/** How many matching project files the `@` picker lists. */
export const FILE_LIMIT = 30;

export interface ChatComposerProps {
  /** What the writer will probably say next, most likely first: the first
   *  grey in the empty box (Tab takes it), all as buttons that send it. */
  suggestions?: string[];
  /** Resolves the agent workspace (skills) - re-loaded whenever it changes. */
  docPath: string | null;
  /** The folder opened or chosen, or null for none. Skills come from
   *  whichever it resolves to. */
  workspaceRoot: string | null;
  /** The conversation the attached files are kept for (ai/scratch.rs). */
  conversation: string;
  selectedText: string | null;
  /** The selection is one picture: the chip says so, rather than count
   *  its alt text's characters. */
  selectionIsPicture?: boolean;
  busy: boolean;
  labels: ChatComposerLabels;
  defaultMode: AgentMode;
  /** The panel and the detached window: the mode picked carries over to
   *  the next conversation. Quick Ask keeps its own. */
  carryMode?: boolean;
  /** The tour's lesson's mode, put in place whenever it changes; the learner
   *  can still pick another. Not carried over. */
  tourMode?: AgentMode | null;
  selectionChip?: SelectionChipHandlers;
  /** The panel and the detached window: a selection rides with one message,
   *  so sending uses it up. Quick Ask's stays for its whole conversation. */
  selectionPerMessage?: boolean;
  /** Quick Ask: no attach, web-search or Deep thinking buttons, and it asks
   *  for a fast answer. */
  compact?: boolean;
  /** Web search on or off to start, its own way (Create looks things up
   *  first); left out, as the button was last left. */
  startWebSearch?: boolean;
  /** The one mode offered, and the mode it starts and stays in (Settings ›
   *  Extensions › Create: Create only). */
  onlyMode?: AgentMode;
  /** Focus the input as the composer appears (default). Off for the phone's
   *  AI sheet, where raising the keyboard right away flashes. */
  focusOnOpen?: boolean;
  /** The docked Quick Ask on a phone: its top row quotes what the request
   *  is about and carries these controls beside it. */
  dockActions?: ReactNode;
  /** The mode picker lists the models under the modes: the panel and the
   *  chat window, not Quick Ask. */
  switchModels?: boolean;
  /** The resolved message (skill expanded) plus any attachments; the caller
   *  tags and sends it. */
  onSend: (
    message: string,
    attachments: ChatAttachment[],
    /** False once the user has removed the selection chip. */
    includeSelection: boolean,
    options: { mode: AgentMode; webSearch: boolean; thinking: ThinkingLevel },
    /** What was typed (before a skill expanded it), for the queue's Edit
     *  to put back. */
    typed: string,
  ) => void;
  /** Lets ChatBody put text back in the box: a queued message being
   *  edited, or the queue a Stop dropped. */
  handle?: RefObject<ChatComposerHandle | null>;
  onStop: () => void;
  onEscape: () => void;
  /** The mode as it is now, on the first render and on every switch. */
  onModeChange?: (mode: PanelMode) => void;
  /** The panel: Research is offered, and a message sent in it is the
   *  topic of a paper, handed here with its text files instead of to
   *  onSend. */
  onResearch?: (topic: string, files: ChatAttachment[]) => void;
  /** What `/` offers instead of skills, where there is one thing to choose
   *  - Research's kind of piece, Create's kind of making - each set by
   *  picking it. */
  kinds?: { key: string; label: string; pick: () => void }[];
  /** The kind picked with `/`, shown while one is: `clear` goes back to
   *  the model's choice. */
  kind?: {
    label: string;
    clearLabel: string;
    clear: () => void;
  } | null;
  /** Web search and Deep thinking always on, their switches not shown
   *  (Create). */
  autoTools?: boolean;
}
