/**
 * Where agents differ in how they speak ACP, read in one place so the
 * exchange (agent-exchange.ts) deals with one shape: what `initialize` says
 * they can do and how they sign in, the older way of offering a mode and a
 * model, and where their errors put the reason.
 *
 * The older way - `modes` and `models` in session/new, set with
 * session/set_mode and set_model (Gemini CLI) - is read as config options,
 * so the same menus and remembered choices serve them.
 */

import { isRecord } from "../../../platform/utils/is-record";
import type { ExternalAgent } from "../../plugins/contributions/agents";

/** What `initialize` answered, as far as Textus reads it. */
export interface Initialized {
  authMethods?: { id: string; type?: string }[];
  agentCapabilities?: { promptCapabilities?: { image?: boolean } };
}

/** What an agent can do, from its `initialize` answer and its manifest. */
export interface AgentCapabilities {
  /** It reads images in a prompt. */
  images: boolean;
  /** The sign-in Textus may run for it when it asks for one: the one its
   *  plugin names (`signIn`), else one the agent runs itself (a browser
   *  opens); a sign-in it wants run in a terminal is the user's, as its
   *  setup says. */
  signIn: string | null;
}

export function capabilitiesOf(
  init: Initialized | null | undefined,
  agent: Pick<ExternalAgent, "signIn">,
): AgentCapabilities {
  const own = init?.authMethods?.find((m) =>
    agent.signIn === undefined
      ? !m.type || m.type === "agent"
      : m.id === agent.signIn,
  );
  return {
    images: !!init?.agentCapabilities?.promptCapabilities?.image,
    signIn: own?.id ?? null,
  };
}

/** Where agents put why they stopped, first found wins: Codex in
 *  `message`, Claude and Qwen in `details`, a server's body in
 *  `error.message`. */
const REASON_AT = [["message"], ["details"], ["error", "message"]];

/** The reason an error's data gives, if any. */
export function reasonOf(data: unknown): string | undefined {
  for (const path of REASON_AT) {
    let at: unknown = data;
    for (const key of path) at = isRecord(at) ? at[key] : undefined;
    if (typeof at === "string" && at.trim()) return at.trim();
  }
  return undefined;
}

interface Connection {
  request<T>(method: string, params: unknown): Promise<T>;
}

/** A session, as setting an option needs it. */
interface Setting {
  connection: Connection;
  sessionId: string;
  older?: boolean;
}

/** What session/new answered. */
export interface Opened {
  sessionId: string;
  configOptions?: unknown;
  modes?: unknown;
  models?: unknown;
}

const LISTS = [
  { id: "mode", list: "availableModes", key: "id", current: "currentModeId" },
  {
    id: "model",
    list: "availableModels",
    key: "modelId",
    current: "currentModelId",
  },
] as const;

/** `opened`'s options: its config options, else its modes and models as
 *  two of them; `older` when they came the older way. */
export function optionsOf(opened: Opened): { raw: unknown; older: boolean } {
  if (opened.configOptions !== undefined)
    return { raw: opened.configOptions, older: false };
  const raw = LISTS.flatMap(({ id, list, key, current }) => {
    const given = id === "mode" ? opened.modes : opened.models;
    if (!isRecord(given) || !Array.isArray(given[list])) return [];
    return [
      {
        id,
        name: id === "mode" ? "Mode" : "Model",
        category: id,
        type: "select",
        currentValue: given[current],
        options: (given[list] as unknown[]).filter(isRecord).map((c) => ({
          value: c[key],
          name: c.name,
          description: c.description,
        })),
      },
    ];
  });
  return { raw, older: raw.length > 0 };
}

/** Sets option `configId` of `session` the way its agent takes it. */
export function setOption(
  { connection, sessionId, older }: Setting,
  configId: string,
  value: string,
): Promise<{ configOptions?: unknown } | null> {
  if (older && configId === "mode")
    return connection.request("session/set_mode", { sessionId, modeId: value });
  if (older && configId === "model")
    return connection.request("session/set_model", {
      sessionId,
      modelId: value,
    });
  return connection.request("session/set_config_option", {
    sessionId,
    configId,
    value,
  });
}
