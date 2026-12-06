/**
 * The online demo's entry (demo.html, `npm run build:demo`): the stand-in
 * backend on the visitor's own files, kept in their browser, then the app
 * itself, unchanged.
 */
import { installTauriStandIn } from "../dev/tauri-shim";
import { loadSettings, writeLocalSettings } from "../prefs/settings-store";
import { setUiState } from "../storage/ui-state";
import { isPhoneLayout } from "../platform/phone-layout";
import { diskMirror } from "./disk-mirror";
import {
  indexedDbFileStore,
  memoryFileStore,
  type FileStore,
} from "./file-store";
import { installDemoBackend } from "./demo-backend";
import { offerResetSamples } from "./reset-samples";
import { DEMO_ROOT, seedFiles } from "./samples";

/** The provider the demo's examples answer as. */
const EXAMPLE_PROVIDER = "anthropic";

/** The visitor's files; on a first visit (or after a reset) the samples,
 *  and the document to open on them. */
async function visitorFiles(
  store: FileStore,
): Promise<{ files: Record<string, string>; open: string | null }> {
  const kept = await store.all().catch(() => ({}));
  if (Object.keys(kept).length) return { files: kept, open: null };
  const seed = await seedFiles(loadSettings().language);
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
  installDemoBackend(disk, {
    changed: () => void mirror.flush(),
    opening: open,
  });
  // The demo's folder is the window's, restored as an iPad restores its
  // last one: there is no picking another.
  setUiState("openFolder", DEMO_ROOT);
  // A first visit starts with the files and Textus AI's buttons in view,
  // beside the page: on a phone's width the page alone.
  // The demo's AI is examples written ahead (demo-ai/demo-examples.ts):
  // the composer names its model so, under a provider that needs no
  // sign-in shown. The language found for this visitor is kept with it,
  // since settings once written are no longer a first run's.
  if (open)
    writeLocalSettings({
      aiProvider: EXAMPLE_PROVIDER,
      agentModels: { [EXAMPLE_PROVIDER]: "example" },
      language: loadSettings().language,
    });
  if (open && !isPhoneLayout()) {
    setUiState("sidebarOpen", true);
    setUiState("agentPanelOpen", true);
  }
  offerResetSamples(store);
  await import("../main");
}

void start();
