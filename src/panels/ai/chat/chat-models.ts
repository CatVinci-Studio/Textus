import { useSettings } from "../../../platform/prefs/SettingsContext";
import { useWhoAnswers } from "./conversation/useWhoAnswers";
import {
  useProviderCatalog,
  type ProviderCatalogEntry,
} from "../provider-catalog";
import { orderProviders } from "../provider-order";
import { readFetchedModels, useModelsFetched } from "../model-info";
import { signInChatModels } from "../sign-in-models";
import {
  isReady,
  localizedLabel,
  useConnectedProviders,
} from "../provider-connection";
import { useExternalAgents } from "../../plugins/contributions/agents";
import { isCustomId, useCustomEndpointsRead } from "../custom-endpoints";
import {
  useAgentOptions,
  type AgentOptionsMenu,
} from "../agents/useAgentOptions";

/** The models menu's group of external agents (plugins' `contributes.agents`). */
export const AGENTS_GROUP = "agents";

/** The model a provider's chat uses now: the one chosen for it, else its
 *  default. */
export function chatModel(
  entry: ProviderCatalogEntry,
  chosen: Record<string, string>,
): string {
  return (
    chosen[entry.id] || entry.agentDefaultModel || entry.knownModels[0] || ""
  );
}

/** The models to offer for a provider: the one in use first, then the rest
 *  it lists, each once. One with no list of its own (Ollama: whatever is
 *  installed) offers what was last fetched from it, and the model chosen
 *  there only while it is the provider in use: one since removed isn't
 *  offered. */
export function modelChoices(
  entry: ProviderCatalogEntry,
  chosen: Record<string, string>,
  fetched: string[] = [],
  inUse = true,
  signIn: string[] | null = null,
): string[] {
  // A sign-in takes only its own models, as Settings offers them.
  if (signIn) {
    const current = chatModel(entry, chosen);
    return [
      ...new Set([...(signIn.includes(current) ? [current] : []), ...signIn]),
    ];
  }
  const own = entry.knownModels.length > 0 || !!entry.agentDefaultModel;
  const current = own || inUse ? chatModel(entry, chosen) : "";
  return [
    ...new Set([
      current,
      entry.agentDefaultModel ?? "",
      ...entry.knownModels,
      ...(own ? [] : fetched),
    ]),
  ].filter(Boolean);
}

/** Whether there is anything to switch to: more than one model across
 *  the providers that are ready. With one, the composer lists no models. */
export function canSwitchModel(groups: { models: string[] }[]): boolean {
  return groups.reduce((n, group) => n + group.models.length, 0) > 1;
}

interface ModelGroup {
  provider: string;
  label: string;
  models: string[];
}

export interface ChatModels {
  /** The model the next message goes to ("" before Settings has one). */
  model: string;
  provider: string;
  /** The providers ready to use, with their models; empty when there is
   *  nothing to switch to. */
  groups: ModelGroup[];
  /** Sets the chat provider and its model, as Settings does. */
  choose: (provider: string, model: string) => void;
  /** The external agent's own options (mode, model, effort), while one
   *  is in use and has said what it offers. */
  agentOptions?: AgentOptionsMenu | null;
}

/** The composer's models, switched without going to Settings. */
export function useChatModels(): ChatModels {
  const { t, settings, setSettings } = useSettings();
  const catalog = useProviderCatalog();
  const { connected } = useConnectedProviders(catalog, settings.aiProvider);
  const active = catalog.find((e) => e.id === settings.aiProvider);
  const ready = orderProviders(
    catalog.filter(
      (e) => e.id === settings.aiProvider || isReady(e, connected[e.id]),
    ),
  );
  const chosen = settings.agentModels;
  useModelsFetched();
  const agents = useExternalAgents();
  const who = useWhoAnswers();
  const agent = agents.find((a) => a.key === who.agent);
  const agentOptions = useAgentOptions(agent?.key ?? null);
  // A provider with nothing to offer isn't listed, not even its name.
  const groups = ready
    .map((entry) => ({
      provider: entry.id,
      // Beside outside agents, whose models these are: Textus AI's.
      label: agents.length
        ? `${t.agentPanelTitle} · ${localizedLabel(entry, t)}`
        : localizedLabel(entry, t),
      models: modelChoices(
        entry,
        chosen,
        readFetchedModels(entry.id)?.models,
        entry.id === settings.aiProvider,
        connected[entry.id]?.oauth ? signInChatModels(entry.id) : null,
      ),
    }))
    .filter((group) => group.models.length > 0);
  if (agents.length)
    groups.push({
      provider: AGENTS_GROUP,
      label: t.chatAgentsGroup,
      models: agents.map((a) => a.name),
    });
  return {
    model: agent ? agent.name : active ? chatModel(active, chosen) : "",
    provider: agent ? AGENTS_GROUP : settings.aiProvider,
    groups: canSwitchModel(groups) ? groups : [],
    agentOptions,
    choose: (provider, model) => {
      if (provider === AGENTS_GROUP)
        return who.setAgent(agents.find((a) => a.name === model)?.key ?? "");
      who.setAgent("");
      setSettings({
        aiProvider: provider as typeof settings.aiProvider,
        agentModels: { ...chosen, [provider]: model },
      });
    },
  };
}

/** Whether a message can go anywhere: an agent chosen, or the selected
 *  provider signed in (or needing no key). Null until that is known, so
 *  the panel doesn't flash a sign-in it then takes back. */
export function useAiSignedIn(forAgent?: string): boolean | null {
  const { settings } = useSettings();
  const catalog = useProviderCatalog();
  const { connected } = useConnectedProviders(catalog, settings.aiProvider);
  const agents = useExternalAgents();
  const who = useWhoAnswers();
  const endpointsRead = useCustomEndpointsRead();
  const agent = forAgent ?? who.agent;
  if (agents.some((a) => a.key === agent)) return true;
  const active = catalog.find((e) => e.id === settings.aiProvider);
  // A chosen endpoint that isn't saved (any more) isn't set up.
  if (!active)
    return endpointsRead && isCustomId(settings.aiProvider) ? false : null;
  const state = connected[active.id];
  if (isReady(active, state)) return true;
  // A check that couldn't answer (null) isn't a no.
  return state && state.apiKey !== null ? false : null;
}
