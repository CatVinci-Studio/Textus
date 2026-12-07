import { currentStrings } from "../../platform/i18n/current";
import { showNotice } from "../../ui/controls/notices";
import { cancelPlaygroundMessage, playgroundAgentMessage } from "./ai/agent";
import type { AgentMessageArgs } from "./ai/agent";
import { DOWNLOAD_URL } from "../../ui/controls/InAppOnly";

type Invoke = (cmd: string, args?: object, options?: unknown) => unknown;
type Args = Record<string, unknown>;

/** Says that a desktop feature is the app's, with the way to get it. */
function tellInApp(): void {
  const t = currentStrings();
  showNotice(t.playgroundInAppNotice, {
    action: {
      label: t.playgroundDownload,
      run: () => openWebPage(DOWNLOAD_URL),
    },
  });
}

function openWebPage(url: string): void {
  window.open(url, "_blank", "noopener");
}

/** What a feature the playground leaves to the app answers: the note, and an
 *  empty answer so the caller goes on as after a cancel. */
const inApp = (empty: unknown) => () => {
  tellInApp();
  return empty;
};

/** Refused, for what is never offered but could still be asked for. */
const refused = () => Promise.reject(currentStrings().playgroundInAppNotice);

/**
 * The commands the playground answers itself, ahead of the stand-in: the AI, the
 * pickers and dialogs a web page has no way to show, the sign-ins it has no
 * way to keep, and the canned answers meant for tests.
 */
const OWN: Record<string, (args: Args) => unknown> = {
  ai_agent_message: (args) =>
    playgroundAgentMessage(args as AgentMessageArgs, currentStrings()),
  ai_cancel: (args) => (cancelPlaygroundMessage(String(args.requestId)), null),
  // Ghost text and the grammar check run on the app's own AI.
  ai_complete: () => "",
  ai_grammar_check: () => [],
  // The playground's AI stands in for every provider, signed in as it were.
  codex_auth_status: () => ({ configured: true }),
  claude_auth_status: () => ({ configured: true }),
  provider_api_key_status: () => false,
  open_web_link: (args) => (openWebPage(String(args.url)), null),
  pick_open_folder: inApp(null),
  pick_attachment_files: inApp([]),
  export_save_dialog: inApp(null),
  open_css_file_dialog: inApp(null),
  codex_login: refused,
  claude_login: refused,
  set_provider_api_key: refused,
  set_custom_endpoint: refused,
  plugin_install_catalog: refused,
  skill_install_catalog: refused,
  plugin_install: refused,
  agent_start: refused,
};

/**
 * Puts the playground's own commands in front of the stand-in's `invoke`, and
 * calls `changed` once each command has run, so what it did to the files
 * can be kept. `opening` is handed to the window as a file opened at
 * launch is: in its first tab. An SVG on the disk is shown from its text.
 */
export function installPlaygroundBackend(
  disk: Readonly<Record<string, string>>,
  { changed, opening }: { changed: () => void; opening: string | null },
): void {
  const internals = window.__TAURI_INTERNALS__;
  if (!internals) return;
  const standIn: Invoke = internals.invoke.bind(internals);
  const own: typeof OWN = {
    ...OWN,
    take_pending_window: () =>
      opening ? { paths: [opening], opened: [opening] } : null,
  };
  internals.invoke = (cmd, args, options) => {
    const answer = own[cmd]
      ? own[cmd]((args ?? {}) as Args)
      : standIn(cmd, args, options);
    return Promise.resolve(answer).finally(changed);
  };
  const fileSrc = internals.convertFileSrc?.bind(internals);
  internals.convertFileSrc = (path, protocol) =>
    path.endsWith(".svg") && path in disk
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(disk[path])}`
      : (fileSrc?.(path, protocol) ?? "");
}
