import { useSyncExternalStore } from "react";
import { openSettingsPage } from "./settings-nav";
import { createSubscribers } from "../utils/store";

/**
 * The provider the Providers page is asked to show: "Connect…" on Models
 * names one, and the page, mounted or not yet, picks it and clears the ask.
 * A page id alone (the deep link `providers`) cannot say which.
 */
let target: string | null = null;
const subscribers = createSubscribers();

/** Opens Providers with `provider` picked. */
export function showProvider(provider: string): void {
  target = provider;
  subscribers.publish();
  openSettingsPage("providers");
}

export function useProviderTarget(): [string | null, () => void] {
  const now = useSyncExternalStore(subscribers.subscribe, () => target);
  return [
    now,
    () => {
      target = null;
    },
  ];
}
