import type { Strings, TextKey } from "../../platform/i18n/strings";
import { explainError } from "../../platform/utils/error-explain";
import { splitAiMark } from "../../platform/utils/error-text";

/**
 * What kind of failure a provider error is, so Textus can say what to do in
 * the user's language above the provider's own message. The backend decides
 * it where the failure is known and marks the error with it
 * (src-tauri/crates/aicompat/src/error_kind.rs, same names); unmarked errors
 * show as they came.
 */
export type AiErrorKind =
  | "notConfigured"
  | "auth"
  | "workspaceKey"
  | "balance"
  | "rateLimit"
  | "server"
  | "timeout"
  | "network"
  | "model"
  | "contextLength";

const TEXT: Record<AiErrorKind, TextKey> = {
  notConfigured: "aiErrorNotConfigured",
  auth: "aiErrorAuth",
  workspaceKey: "aiErrorWorkspaceKey",
  balance: "aiErrorBalance",
  rateLimit: "aiErrorRateLimit",
  server: "aiErrorServer",
  timeout: "aiErrorTimeout",
  network: "aiErrorNetwork",
  model: "aiErrorModel",
  contextLength: "aiErrorContextLength",
};

/** The provider's message, and the kind the backend marked it with. */
export function readAiError(text: string): {
  message: string;
  kind: AiErrorKind | null;
} {
  const [message, mark] = splitAiMark(text);
  const kind = mark && mark in TEXT ? (mark as AiErrorKind) : null;
  return { message, kind };
}

/** What to do about each kind, in the user's language. */
export function aiErrorTexts(t: Strings): Record<AiErrorKind, string> {
  return Object.fromEntries(
    Object.entries(TEXT).map(([kind, key]) => [kind, t[key]]),
  ) as Record<AiErrorKind, string>;
}

/** The provider's message with what to do above it, when Textus knows;
 *  other failures as {@link explainError} says them. */
export function explainAiError(text: string, t: Strings): string {
  const { message, kind } = readAiError(text);
  return kind ? `${t[TEXT[kind]]}\n${message}` : explainError(message, t);
}
