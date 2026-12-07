import { currentStrings } from "../../platform/i18n/current";
import { showConfirm } from "../../ui/controls/app-dialog";
import { registerCommand } from "../../ui/registry/commands";
import { registerContextItems } from "../../ui/registry/context-menu-items";
import { LOCAL_KEYS } from "../../platform/storage/local";
import type { FileStore } from "./file-store";

/** Forgets the visitor's files and what the page remembered of them (tabs,
 *  folder, conversations), keeping their settings, and starts again: the
 *  next load seeds the samples afresh. */
async function resetSamples(store: FileStore): Promise<void> {
  const t = currentStrings();
  const ok = await showConfirm(t.playgroundResetConfirm, {
    okLabel: t.playgroundResetOk,
    cancelLabel: t.cancel,
    danger: true,
  });
  if (!ok) return;
  await store.clear().catch(() => {});
  try {
    const settings = localStorage.getItem(LOCAL_KEYS.settings);
    localStorage.clear();
    sessionStorage.clear();
    if (settings !== null) localStorage.setItem(LOCAL_KEYS.settings, settings);
  } catch {
    // Storage unavailable: nothing was kept there to forget.
  }
  location.reload();
}

/** Reset the Samples…: in the file tree's menu and the command palette. */
export function offerResetSamples(store: FileStore): void {
  const run = () => void resetSamples(store);
  registerCommand({
    id: "playground.reset-samples",
    title: (t) => t.playgroundResetSamples,
    run,
  });
  registerContextItems("file/context", () => [
    {
      label: currentStrings().playgroundResetSamples,
      plugin: "playground",
      onSelect: run,
    },
  ]);
}
