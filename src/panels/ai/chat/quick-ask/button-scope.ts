import type { Strings } from "../../../../platform/i18n/strings";
import type { Lang } from "../../../../platform/i18n/langs";
import { fill } from "../../../../platform/i18n/fill";
import { plural } from "../../../../platform/i18n/plural";

/** Past this many units a request shows the document as an outline and the
 *  caret's section, not whole: the room every model has (`Room::least` in
 *  src-tauri/crates/ai/src/agent/room.rs), so a button then acts on that section. */
export const LONG_DOCUMENT_UNITS = 32_768;

// The CJK ranges the backend counts as 3 (`char_units`, ai/project/files.rs).
const WIDE =
  /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef\u{20000}-\u{3ffff}]/gu;

/** `text`'s size as the request budgets it: a character, CJK as 3. */
export function charUnits(text: string): number {
  const pairs = text.match(/[\uD800-\uDBFF]/g)?.length ?? 0;
  return text.length - pairs + 2 * (text.match(WIDE)?.length ?? 0);
}

/** What a button needs to know of the document in front. */
export interface DocumentFacts {
  units: number;
  /** The document has headings to make sections of. */
  headings: boolean;
  /** The heading of the caret's section (to the next heading at its level
   *  or above); null before the first heading. */
  section: string | null;
}

/** What a click acts on. */
export type ButtonScope =
  | { kind: "selection"; chars: number }
  | { kind: "document" }
  | { kind: "section"; heading: string | null };

/** The selection; else the whole document, or the caret's section once the
 *  document is too long to send whole and has sections. */
export function buttonScope(
  selectedText: string | null,
  facts: DocumentFacts | null,
): ButtonScope {
  if (selectedText)
    return { kind: "selection", chars: [...selectedText].length };
  if (facts && facts.units > LONG_DOCUMENT_UNITS && facts.headings)
    return { kind: "section", heading: facts.section };
  return { kind: "document" };
}

/** The line over the buttons: what a click acts on. */
export function scopeLine(t: Strings, lang: Lang, scope: ButtonScope): string {
  switch (scope.kind) {
    case "selection":
      return plural(t.aiButtonsOnSelection, scope.chars, lang);
    case "section":
      return t.aiButtonsOnSection;
    case "document":
      return t.aiButtonsOnDocument;
  }
}

/** The scope as the message names it, in the UI language. */
export function scopePhrase(t: Strings, scope: ButtonScope): string {
  switch (scope.kind) {
    case "selection":
      return t.aiScopeSelection;
    case "document":
      return t.aiScopeDocument;
    case "section":
      return scope.heading === null
        ? t.aiScopeOpening
        : fill(t.aiScopeSection, { heading: scope.heading });
  }
}
