import { within } from "../deadlines";
import { isDeadline } from "./rpc";
import { showConfirm } from "../../../ui/controls/app-dialog";
import { fill } from "../../../platform/i18n/fill";
import { hasTextusAi } from "../../../platform/capabilities";
import { addInlineSource } from "../../../ui/registry/inline-sources";
import { plugins as pluginsIpc } from "../../../platform/ipc";
import { type PluginScope } from "./broker-scope";
import { withParams } from "./api-params";
import { errorText } from "../../../platform/utils/error-text";

/** What Rust refuses a call with until the user answers. */
const NOT_ALLOWED = "plugin-ai-not-allowed";
const OVER_LIMIT = "plugin-ai-limit";

interface Message {
  role: "user" | "assistant";
  content: string;
}

/** A conversation as one prompt: the model is asked for the next turn. */
export function promptOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value) || !value.length)
    throw new Error("messages is a list of { role, content }.");
  const turns = value.map((m: Partial<Message>) => {
    if (
      (m?.role !== "user" && m?.role !== "assistant") ||
      typeof m.content !== "string"
    )
      throw new Error("messages is a list of { role, content }.");
    return m as Message;
  });
  if (turns.length === 1) return turns[0].content;
  return turns
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
    .concat("Assistant:")
    .join("\n\n");
}

/** Each plugin's inline sources, by `<plugin id>#<its id>`. */
const inline = new Map<string, () => void>();

/** Takes away a stopped plugin's inline sources. */
export function stopPluginAi(plugin: string): void {
  for (const [key, remove] of inline)
    if (key.startsWith(`${plugin}#`)) {
      remove();
      inline.delete(key);
    }
}

/** `textus.ai.complete`, `textus.ai.stream` and `textus.ai.available`:
 *  the user's writing model, asked once per plugin and within its monthly
 *  tokens. */
export function aiModelHandlers(p: PluginScope) {
  const ask = async (more: boolean, limit: number) => {
    const t = p.t();
    const words = fill(more ? t.pluginAiLimit : t.pluginAiAsk, {
      plugin: p.name(),
      limit: limit.toLocaleString(),
    });
    const ok = await showConfirm(words, {
      title: p.name(),
      okLabel: t.pluginAiAllow,
      cancelLabel: t.cancel,
    });
    if (ok) await pluginsIpc.aiAllow(p.id, more);
    return ok;
  };
  /** `run` with the request's instructions and prompt, the user asked
   *  first where Rust refuses until they answer. */
  const gated = async (
    system: string | undefined,
    messages: unknown,
    run: (instructions: string, prompt: string) => Promise<string>,
  ): Promise<string> => {
    if (!hasTextusAi) throw new Error("Textus AI isn't available here.");
    const prompt = promptOf(messages);
    const instructions = system ?? "";
    let refusal: string;
    try {
      return await run(instructions, prompt);
    } catch (error) {
      refusal = errorText(error);
      if (refusal !== NOT_ALLOWED && refusal !== OVER_LIMIT) throw error;
    }
    const { limit } = await pluginsIpc.aiStatus(p.id);
    if (!(await ask(refusal === OVER_LIMIT, limit)))
      throw new Error("The user didn't allow it.");
    return run(instructions, prompt);
  };
  return {
    "ai.registerInlineCompletion": withParams(
      { id: "string", label: "string?" },
      ({ id: own, label }) => {
        const key = `${p.id}#${own}`;
        inline.get(key)?.();
        inline.set(
          key,
          addInlineSource({
            key,
            plugin: p.id,
            label: label ?? p.name(),
            provide: (request) =>
              p
                .request<unknown>(
                  "$inlineCompletion",
                  { id: own, ...request },
                  within("inline"),
                )
                .then(
                  (text) => (typeof text === "string" ? text : null),
                  (err: unknown) => {
                    // Past its time the suggestion is dropped, not an error.
                    if (isDeadline(err)) return null;
                    throw err;
                  },
                ),
          }),
        );
      },
    ),
    "ai.unregisterInlineCompletion": withParams({ id: "string" }, ({ id }) => {
      const key = `${p.id}#${id}`;
      inline.get(key)?.();
      inline.delete(key);
    }),
    "ai.available": async () =>
      hasTextusAi && (await pluginsIpc.aiStatus(p.id)).on,
    "ai.complete": withParams(
      { system: "string?", messages: "unknown", cancelId: "string?" },
      ({ system, messages, cancelId }) =>
        gated(system, messages, (instructions, prompt) =>
          pluginsIpc.aiComplete(p.id, instructions, prompt, cancelId ?? null),
        ),
    ),
    "ai.stream": withParams(
      {
        system: "string?",
        messages: "unknown",
        stream: "string",
        cancelId: "string?",
      },
      ({ system, messages, stream: id, cancelId }) =>
        gated(system, messages, (instructions, prompt) =>
          pluginsIpc.aiStream(
            p.id,
            instructions,
            prompt,
            (text) => {
              void p.request("$aiStreamText", { stream: id, text });
            },
            cancelId ?? null,
          ),
        ),
    ),
  };
}
