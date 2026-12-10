import { backend } from "./backend";
import { Channel } from "@tauri-apps/api/core";
import type { ImageHost } from "./prefs/SettingsContext";
import type { CustomEndpointStatus } from "./bindings/auth";
import { aiCommand } from "./ipc-call";

/** Backend commands for signing in: AI providers, custom endpoints, picture hosts. */

/** What every sign-in's status command answers (more, for some). */
interface OauthStatus {
  configured: boolean;
}

/** One endpoint as custom_endpoints_status reports it (Rust's
 *  `CustomEndpointStatus`). The key itself never comes back, only
 *  `has_api_key`. */
export type CustomEndpointConfig = CustomEndpointStatus;

/** What the settings page saves for an endpoint; `id` null adds one. */
export interface CustomEndpointEdit {
  id: string | null;
  name: string;
  baseUrl: string;
  apiKey: string | null;
  model: string;
  /** The catalog provider the server is; empty for a plain one. */
  behavesLike: string;
}

/** Provider ids with an OAuth flow and their command names, looked up by
 *  provider id as the picker iterates the catalog. */
const OAUTH_COMMANDS = {
  openai: {
    status: backend.ai.codex_auth_status,
    login: backend.ai.codex_login,
    logout: backend.ai.codex_logout,
  },
  anthropic: {
    status: backend.ai.claude_auth_status,
    login: backend.ai.claude_login,
    logout: backend.ai.claude_logout,
  },
} as const;
type OauthProvider = keyof typeof OAUTH_COMMANDS;

export const auth = {
  oauthStatus: (providerId: string): Promise<OauthStatus> =>
    OAUTH_COMMANDS[providerId as OauthProvider].status(),
  /** Signs in through the browser. `onUrl` gets the sign-in page's URL as
   *  the browser is asked to open it, for when it doesn't open. */
  oauthLogin: (providerId: string, onUrl?: (url: string) => void) => {
    const channel = new Channel<string>();
    if (onUrl) channel.onmessage = onUrl;
    return OAUTH_COMMANDS[providerId as OauthProvider].login(channel);
  },
  oauthLogout: (providerId: string) =>
    OAUTH_COMMANDS[providerId as OauthProvider].logout(),

  providerApiKeyStatus: (provider: string) =>
    backend.ai.provider_api_key_status(provider),
  setProviderApiKey: (provider: string, key: string) =>
    backend.ai.set_provider_api_key(provider, key),
  clearProviderApiKey: (provider: string) =>
    backend.ai.clear_provider_api_key(provider),

  customEndpointsStatus: () => backend.ai.custom_endpoints_status(),
  /** Resolves to the endpoint's id, a new one's too. */
  setCustomEndpoint: (e: CustomEndpointEdit) =>
    backend.ai.set_custom_endpoint(
      e.id,
      e.name,
      e.baseUrl,
      e.apiKey,
      e.model,
      e.behavesLike || null,
    ),
  clearCustomEndpoint: (id: string) => backend.ai.clear_custom_endpoint(id),
  fetchCustomModels: (
    id: string | null,
    baseUrl: string,
    apiKey: string | null,
  ) => aiCommand(backend.ai.fetch_custom_models, id, baseUrl, apiKey),
};

/** Image-host tokens, kept in the provider-key store under the id Rust
 *  gives each host. */
const keyOf = (host: ImageHost) => backend.files.image_host_key_id(host);
export const imageHostAuth = {
  tokenStatus: async (host: ImageHost) =>
    auth.providerApiKeyStatus(await keyOf(host)),
  setToken: async (host: ImageHost, token: string) =>
    auth.setProviderApiKey(await keyOf(host), token),
  clearToken: async (host: ImageHost) =>
    auth.clearProviderApiKey(await keyOf(host)),
};
