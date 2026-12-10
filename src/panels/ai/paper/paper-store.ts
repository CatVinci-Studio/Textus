import { PAPER_TURN } from "../../../platform/bindings/ai-agent";
import { useSyncExternalStore } from "react";
import type { AgentTurn } from "../types";
import type {
  BudgetCounts,
  Genre,
  GenreForm,
  Outline,
  PaperEvent,
  PaperPhase,
  SectionStatus,
} from "../../../platform/bindings/ai-paper";
import type { PaperSources } from "./paper-document";
import { createSubscribers } from "../../../platform/utils/store";
import UNSPACED_LANGUAGES from "./unspaced-languages.json";

/** The name a paper card's turns go by in the conversation; Rust keeps
 *  them from the model. */
export { PAPER_TURN };

/** What the conversation keeps of a paper: enough to draw its card. */
export interface PaperCardInfo {
  /** This paper's card, in this session's store. */
  key: string;
  topic: string;
}

/** One research question as the card lists it. */
export interface QuestionState {
  text: string;
  /** Waiting for a helper, being researched, finished or failed. */
  state: "waiting" | "active" | "done" | "failed";
  notes: number;
}

/** One thing a research helper did, as the card's recent list shows it. */
interface PaperActivity {
  /** Unique in its run: the list's key. */
  id: number;
  question: number;
  /** The tool called and its arguments, worded as the chat words them. */
  tool: string;
  arguments: string;
}

/** How many of the helpers' latest steps the card keeps. */
export const RECENT_ACTIVITY = 4;

/** A paper's run as its card shows it. Session only: a card reopened from
 *  History has none, and says its run has ended. */
export interface PaperRunState {
  phase: PaperPhase | "starting";
  /** What the paper is on: its title until the finished paper has one. */
  topic: string;
  /** The paper's id in its project's `papers/`, once research has made it. */
  paperId: string | null;
  /** The kind of piece and its length in characters, once chosen. */
  genre: Genre | null;
  targetChars: number | null;
  /** What the app does differently for its genre, once chosen. */
  form: GenreForm | null;
  sections: Record<number, SectionStatus>;
  used: BudgetCounts | null;
  outline: Outline | null;
  /** Approve was pressed: the outline is saved and drafting starting. */
  approving: boolean;
  /** Why the run stopped, when it failed. */
  error: string | null;
  /** Paused by the user, or found stopped when its card came back: it
   *  goes on from what was kept. */
  paused: boolean;
  /** The paper is written in the document for good. */
  written: boolean;
  /** Its pictures still to come into the document. */
  picturesLeft: number;
  /** "characters" or "words", in the UI language: the outline's lengths. */
  unit: string;
  /** The tail of what the planner is thinking, while it plans. */
  thinking: string;
  questions: QuestionState[];
  /** The helpers' latest steps, newest first. */
  recent: PaperActivity[];
  /** When the run entered its phase, for the time it has spent there. */
  phaseSince: number;
  /** The outline as the outliner writes it, before it is whole. */
  outlineDraft: {
    attempt: number;
    thesis: string | null;
    titles: string[];
  } | null;
  /** What each section's writer has written so far. */
  sectionText: Record<number, string>;
  /** False when research can't search the web; null until it says. */
  webSearch: boolean | null;
  /** What the sections may cite, once drafting has begun. */
  sources: PaperSources | null;
}

const NEW_RUN: PaperRunState = {
  phase: "starting",
  topic: "",
  paperId: null,
  genre: null,
  targetChars: null,
  form: null,
  sections: {},
  used: null,
  outline: null,
  approving: false,
  error: null,
  paused: false,
  written: false,
  picturesLeft: 0,
  unit: "",
  thinking: "",
  questions: [],
  recent: [],
  phaseSince: 0,
  outlineDraft: null,
  sectionText: {},
  webSearch: null,
  sources: null,
};

const runs = new Map<string, PaperRunState>();
const subscribers = createSubscribers();

export function paperRun(key: string): PaperRunState | undefined {
  return runs.get(key);
}

export function updatePaperRun(
  key: string,
  change: (run: PaperRunState) => Partial<PaperRunState>,
) {
  const run = runs.get(key) ?? { ...NEW_RUN, phaseSince: Date.now() };
  runs.set(key, { ...run, ...change(run) });
  subscribers.publish();
}

/** A run's state changed by one of its events. */
export function applyPaperEvent(key: string, event: PaperEvent) {
  updatePaperRun(key, (run) => {
    switch (event.type) {
      case "phase":
        return run.phase === event.phase
          ? {}
          : { phase: event.phase, thinking: "", phaseSince: Date.now() };
      case "section":
        return { sections: { ...run.sections, [event.index]: event.status } };
      case "budget":
        return { used: event.used };
      case "outlineReady":
        return { outline: event.outline };
      case "error":
        // A helper's failure costs one question, not the run: shown only
        // if the run then fails.
        return {};
      case "ready":
        return {};
      case "outlineDraft":
        return {
          outlineDraft: {
            attempt: event.attempt,
            thesis: event.thesis ?? null,
            titles: event.titles,
          },
        };
      case "sectionText":
        return {
          sectionText: { ...run.sectionText, [event.index]: event.text },
        };
      case "sources":
        return {
          sources: { heading: event.heading, sources: event.sources },
        };
      case "genre":
        return {
          genre: event.genre,
          targetChars: event.targetChars,
          form: event.form,
        };
      case "webSearch":
        return { webSearch: event.available };
      case "thinking":
        return { thinking: event.text };
      case "questions":
        return {
          questions: event.questions.map((text) => ({
            text,
            state: "waiting",
            notes: 0,
          })),
        };
      case "activity":
        return {
          questions: withQuestion(run.questions, event.question, (q) => ({
            state: "active",
            notes: q.notes + (event.tool === "add_note" ? 1 : 0),
          })),
          recent: [
            {
              id: (run.recent[0]?.id ?? 0) + 1,
              question: event.question,
              tool: event.tool,
              arguments: event.arguments,
            },
            ...run.recent,
          ].slice(0, RECENT_ACTIVITY),
        };
      case "questionDone":
        return {
          questions: withQuestion(run.questions, event.question, () => ({
            state: event.failed ? "failed" : "done",
            notes: event.notes,
          })),
        };
      case "drawFigures":
        // Answered by the writer's hook, not shown.
        return {};
    }
  });
}

/** `questions` with question `index` changed, the rest as they were. */
function withQuestion(
  questions: QuestionState[],
  index: number,
  change: (q: QuestionState) => Partial<QuestionState>,
): QuestionState[] {
  if (!questions[index]) return questions;
  return questions.map((q, i) => (i === index ? { ...q, ...change(q) } : q));
}

const subscribe = subscribers.subscribe;

/** The run behind card `key`, re-rendering as it changes. */
export function usePaperRun(key: string): PaperRunState | undefined {
  return useSyncExternalStore(subscribe, () => runs.get(key));
}

/** What a card's buttons do, registered by the editor that runs papers. */
interface PaperActions {
  approve: (key: string, outline: Outline) => void;
  /** Pauses the run: what it kept stays, to go on from. */
  stop: (key: string) => void;
  /** Goes on with a paused or failed paper from what it kept. */
  resume: (key: string) => void;
  /** A card with no run - the app was restarted - learns how far its
   *  paper came. */
  restore: (key: string, topic: string) => void;
}

/** A new paper's card key, which is also its id in `papers/`:
 *  lowercase hex of the time, as Rust's `new_id`, so ids sort by age. */
export function newPaperId(): string {
  const nanos =
    BigInt(Date.now()) * 1_000_000n + BigInt(Math.floor(Math.random() * 1e6));
  return nanos.toString(16);
}

let actions: PaperActions | null = null;

/** Cards that asked to be restored before the editor that runs papers
 *  was there to hear it - a card's effects run before its editor's. */
const toRestore = new Map<string, string>();

/** The active editor's controls: the cards on show are its conversation's.
 *  Every tab's editor stays mounted, so only the active one may hold them. */
export function setPaperActions(next: PaperActions) {
  actions = next;
  for (const [key, topic] of toRestore) next.restore(key, topic);
  toRestore.clear();
}

/** Lets `mine` go, unless another editor has taken over since. */
export function clearPaperActions(mine: PaperActions) {
  if (actions === mine) actions = null;
}

/** Asks how far card `key`'s paper came, now or once papers can run. */
export function restorePaperCard(key: string, topic: string) {
  if (actions) actions.restore(key, topic);
  else toRestore.set(key, topic);
}

export function paperActions(): PaperActions | null {
  return actions;
}

/** The turns that put a paper's card in the conversation: the user's ask,
 *  and the card. */
export function paperCardTurns(
  key: string,
  topic: string,
  ask: string,
): AgentTurn[] {
  const info: PaperCardInfo = { key, topic };
  return [
    { kind: "User", text: ask },
    {
      kind: "ToolCall",
      call_id: `${PAPER_TURN}-${key}`,
      name: PAPER_TURN,
      arguments: "{}",
    },
    {
      kind: "ToolResult",
      call_id: `${PAPER_TURN}-${key}`,
      output: JSON.stringify(info),
    },
  ];
}

/** A card turn's paper, or null for any other result. */
export function parsePaperCard(
  callId: string,
  output: string,
): PaperCardInfo | null {
  if (!callId.startsWith(`${PAPER_TURN}-`)) return null;
  try {
    const info = JSON.parse(output) as Partial<PaperCardInfo>;
    return typeof info.key === "string" && typeof info.topic === "string"
      ? { key: info.key, topic: info.topic }
      : null;
  } catch {
    return null;
  }
}

/** What the conversation says once the paper is in the document. */
export function paperWrittenTurns(reply: string): AgentTurn[] {
  return [{ kind: "Assistant", text: reply }];
}

/** Whether `language` (a tag such as "zh-Hant") is written without spaces,
 *  so a paper's length is counted in characters, not words. The list is
 *  Rust's too (`counts_characters` in `ai/paper/checks.rs`), which measures
 *  the paper by it: the card's unit can't say otherwise. */
export function countsCharacters(language: string): boolean {
  const tag = language.toLowerCase();
  return UNSPACED_LANGUAGES.some((l) => tag.startsWith(l));
}

/** The language a paper on `topic` is written in: Chinese for a topic in
 *  Chinese characters when the UI isn't Chinese or Japanese, else the UI's. */
export function paperLanguage(topic: string, uiLanguage: string): string {
  const han = /[一-鿿]/.test(topic);
  const kana = /[぀-ヿ]/.test(topic);
  const hangul = /[가-힯]/.test(topic);
  if (kana) return "ja";
  if (hangul) return "ko";
  if (han && !/^(zh|ja)/.test(uiLanguage)) return "zh";
  if (!han && countsCharacters(uiLanguage) && /[a-z]{3}/i.test(topic))
    return "en";
  return uiLanguage;
}
