/**
 * The playground's entry (playground.html, `npm run build:playground`):
 * the stand-in backend on the visitor's own files, kept in their browser,
 * then the app itself, unchanged.
 */
import { installTauriStandIn } from "../../platform/dev/tauri-shim";
import { detectLang, type Lang } from "../../platform/i18n/langs";
import {
  loadSettings,
  writeLocalSettings,
} from "../../platform/prefs/settings-store";
import { setUiState } from "../../platform/storage/ui-state";
import { isPhoneLayout } from "../../platform/phone-layout";
import { diskMirror } from "./disk-mirror";
import {
  indexedDbFileStore,
  memoryFileStore,
  type FileStore,
} from "./file-store";
import { installPlaygroundBackend } from "./backend";
import { offerResetSamples } from "./reset-samples";
import { PLAYGROUND_ROOT, seedFiles } from "./samples";

/** The provider the playground's examples answer as. */
const EXAMPLE_PROVIDER = "anthropic";

/** A first visit's language: the one the link names (`?lang=`, as the
 *  site's pages link here), else the one found for the browser. */
function firstLanguage(): Lang {
  const asked = new URLSearchParams(window.location.search).get("lang");
  return asked ? detectLang(asked) : loadSettings().language;
}

/** The visitor's files; on a first visit (or after a reset) the samples,
 *  and the document to open on them. */
async function visitorFiles(
  store: FileStore,
): Promise<{ files: Record<string, string>; open: string | null }> {
  const kept = await store.all().catch(() => ({}));
  if (Object.keys(kept).length) return { files: kept, open: null };
  const seed = await seedFiles(firstLanguage());
  await store.apply(seed.files, []).catch(() => {});
  return seed;
}

async function start(): Promise<void> {
  // Without IndexedDB (a browser's strictest privacy mode), the files last
  // for this visit only.
  const store =
    typeof indexedDB === "undefined" ? memoryFileStore() : indexedDbFileStore();
  const { files, open } = await visitorFiles(store);
  const disk = { ...files };
  installTauriStandIn(disk);
  const mirror = diskMirror(store, disk);
  installPlaygroundBackend(disk, {
    changed: () => void mirror.flush(),
    opening: open,
  });
  // The playground's folder is the window's, restored as an iPad restores its
  // last one: there is no picking another.
  setUiState("openFolder", PLAYGROUND_ROOT);
  // A first visit starts with the files and Textus AI's buttons in view,
  // beside the page: on a phone's width the page alone.
  // The playground's AI is examples written ahead (playground-ai/playground-examples.ts):
  // the composer names its model so, under a provider that needs no
  // sign-in shown. The language found for this visitor is kept with it,
  // since settings once written are no longer a first run's.
  if (open)
    writeLocalSettings({
      aiProvider: EXAMPLE_PROVIDER,
      agentModels: { [EXAMPLE_PROVIDER]: "example" },
      language: firstLanguage(),
    });
  if (open && !isPhoneLayout()) {
    setUiState("sidebarOpen", true);
    setUiState("agentPanelOpen", true);
  }
  offerResetSamples(store);
  await import("../../main");
}

void start();
