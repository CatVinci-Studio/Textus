import { explainError } from "../../../platform/utils/error-explain";
import { currentStrings } from "../../../platform/i18n/current";
import { readAiError, type AiErrorKind } from "../error-messages";

/** The error row, with a retry button when the failed send is resendable
 *  (`onRetry` null otherwise). */
export function ErrorRow({
  error,
  retryLabel,
  onRetry,
  explanations,
}: {
  error: string;
  retryLabel: string;
  onRetry: (() => void) | null;
  /** What to do, per recognized kind of failure. */
  explanations?: Partial<Record<AiErrorKind, string>>;
}) {
  const { message, kind } = readAiError(error);
  const explanation = kind ? explanations?.[kind] : undefined;
  return (
    <div className="agent-error">
      {explanation && (
        <div className="agent-error-explanation">{explanation}</div>
      )}
      <div className={explanation ? "agent-error-detail" : undefined}>
        {/* Not a service's: Textus's own or the system's, in the UI's
            language where it is known. */}
        {explanation ? message : explainError(message, currentStrings())}
      </div>
      {onRetry && (
        <button
          className="tx-button small inline-chat-action agent-error-retry"
          onClick={onRetry}
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}
