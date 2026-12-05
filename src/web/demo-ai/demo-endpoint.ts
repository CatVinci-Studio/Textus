import type { TextKey } from "../../i18n/strings";
import type { DemoAnswer, DemoRequest } from "./demo-turns";

/** Where the demo's AI answers: the website's /demo/ai, or `mock` in a
 *  dev server with no endpoint behind it. */
const DEMO_AI_URL: string = import.meta.env.VITE_DEMO_AI_URL || "/demo/ai";

/** The endpoint's error codes, each as one plain line. */
const ERROR_TEXT: Record<string, TextKey> = {
  limit: "webDemoErrorLimit",
  budget: "webDemoErrorBudget",
  too_long: "webDemoErrorTooLong",
  blocked: "webDemoErrorBlocked",
  upstream: "webDemoErrorUpstream",
};

/** A request the endpoint turned down, as the line to show for it. */
export class DemoAiError extends Error {
  constructor(readonly text: TextKey) {
    super(text);
  }
}

/** The error code's line; anything unknown (a network failure, a page that
 *  isn't the endpoint) reads as the AI not answering. */
export function errorText(code: unknown): TextKey {
  return (
    (typeof code === "string" && ERROR_TEXT[code]) || "webDemoErrorUpstream"
  );
}

const isList = (value: unknown): value is unknown[] => Array.isArray(value);

/** The endpoint's answer to `request`. Throws DemoAiError. */
export async function askDemoAi(
  request: DemoRequest,
  signal?: AbortSignal,
  url: string = DEMO_AI_URL,
  send: typeof fetch = fetch,
): Promise<DemoAnswer> {
  if (import.meta.env.DEV && url === "mock")
    return (await import("./demo-mock")).mockAnswer(request, signal);
  let body: Record<string, unknown> | null = null;
  try {
    const response = await send(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
      signal,
    });
    body = (await response.json()) as Record<string, unknown>;
  } catch (err) {
    if (signal?.aborted) throw err;
  }
  if (!body || body.ok !== true) throw new DemoAiError(errorText(body?.error));
  return {
    reply: typeof body.reply === "string" ? body.reply : "",
    edits: isList(body.edits) ? (body.edits as DemoAnswer["edits"]) : [],
    comments: isList(body.comments)
      ? (body.comments as DemoAnswer["comments"])
      : [],
  };
}
