import { useSyncExternalStore } from "react";
import { createSubscribers } from "../../platform/utils/store";

/**
 * What the Providers group on the Models page is asked to do: "Connect…" on
 * a model row names a provider to select, and the deep link `providers` only
 * asks to be scrolled to. The group, mounted or not yet, does it and clears
 * the ask. A page id alone cannot say which provider.
 */
export interface ProviderAsk {
  /** The provider to select; none to only scroll to the group. */
  provider: string | null;
}

let ask: ProviderAsk | null = null;
const subscribers = createSubscribers();

/** Asks the group to scroll into view, selecting `provider` if given (an
 *  earlier ask's provider is kept when none is). */
export function askProviders(provider: string | null = null): void {
  ask = { provider: provider ?? ask?.provider ?? null };
  subscribers.publish();
}

export function useProviderAsk(): [ProviderAsk | null, () => void] {
  const now = useSyncExternalStore(subscribers.subscribe, () => ask);
  return [
    now,
    () => {
      ask = null;
    },
  ];
}
