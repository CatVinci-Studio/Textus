import type { SentenceHunk } from "./revision/sentence-diff";
import type { EditAction } from "../../editor/markdown/edit-actions";
import type {
  ChatAttachment as Attachment,
  ImageAttachment as Image,
  ThinkingLevel as Thinking,
  WebSource as Source,
} from "../../platform/bindings/ai-agent";
import type { AgentMode } from "../../platform/prefs/settings-values";

/** A validated propose_edit payload: what to do, where, and with what text. */
export interface EditProposal {
  action: EditAction;
  /** The block the edit is in, and the run's last block for a run. Absent for
   *  `append`, `replace_selection`, `insert_at_cursor`, and an edit of a still
   *  undecided proposal (`anchor` quotes it). */
  block?: string;
  lastBlock?: string;
  /** The text the edit is about, as the document had it: the run's text,
   *  or the words inside it an insertion goes next to. */
  anchor?: string;
  /** New markdown content; absent only for `delete`. */
  text?: string;
  /** One sentence on why, shown on the proposal card (optional). */
  reason?: string;
  /** An edit by sentences, as the backend resolved it: the run's units,
   *  same or changed (doc_blocks/edit.rs). Absent for whole new text, which
   *  is compared with its original once finished. */
  hunks?: SentenceHunk[];
  /** An edit by sentences: the run's original units, which its streaming
   *  changes name by index. */
  units?: string[];
  /** An edit of a proposal still undecided, as the backend made it in that
   *  proposal (tools/joins.rs): its text as it read, and with the edit. */
  joined?: { into: string; text: string };
  /** A generate_image proposal's picture, held by the backend until Accept
   *  saves it; `text` names it by generatedImageSrc(id) until then. */
  image?: {
    id: string;
    alt: string;
    width: number;
    height: number;
    /** Still being made: the document shows its frame until it comes. */
    pending?: boolean;
  };
}

/** One skill, from the global or the project's skills folder. The prompt is
 *  used when the user forces a skill manually. */
export interface AgentSkill {
  name: string;
  description: string;
  prompt: string;
  /** Optional so a minimal skill still type-checks. */
  category?: string | null;
  invocation?: "both" | "userOnly" | "hidden";
  source?: "builtin" | "global" | "project";
  overridesBuiltin?: boolean;
  modes?: AgentMode[];
  labels?: Record<string, { label: string; hint: string }>;
  aliases?: Record<string, string[]>;
  packs?: string[];
  version?: string | null;
  basedOn?: string | null;
  builtinUpdated?: boolean;
}

/**
 * A file attached to a chat message. Anything with text is extracted and
 * inlined; images travel as base64 as the provider's own image part.
 */
export type ChatAttachment = Attachment;

/** The image half of a ChatAttachment. */
export type ImageAttachment = Image;

/** How hard the model is asked to think: Fast from Quick Ask, Deep while
 *  Deep thinking is on, Auto (the provider's default) otherwise. */
export type ThinkingLevel = Thinking;

/** A web page a reply cites as [n], numbered once per conversation. */
export type WebSource = Source;

/** AgentTurn as the frontend keeps it: a ToolCall's reasoning and a
 *  ToolResult's images are dropped first, and a saved User turn may have none. */
export type AgentTurn =
  | { kind: "User"; text: string; images?: ImageAttachment[] }
  | { kind: "Assistant"; text: string; sources?: WebSource[] }
  | {
      kind: "ToolCall";
      call_id: string;
      name: string;
      arguments: string;
      /** A note it left (add_comment) that the writer marked done: kept in
       *  the record the model reads, never placed on the document again.
       *  Frontend only; the backend ignores it. */
      done?: boolean;
    }
  | {
      kind: "ToolResult";
      call_id: string;
      output: string;
      /** For a proposal (an edit, a picture) or a tool not offered: whether
       *  the backend turned it down. As `refused` on aicompat's AgentTurn. */
      refused?: boolean;
    };
