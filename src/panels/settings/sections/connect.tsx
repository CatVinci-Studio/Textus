import type { ReactNode } from "react";
import type { Strings } from "../../../platform/i18n/strings";
import { useProviderCatalog } from "../../ai/provider-catalog";
import { isReady, useConnectedProviders } from "../../ai/provider-connection";
import { showProvider } from "../../../ui/registry/settings-nav";
import { useSettingsIndexing } from "../indexing";

/** A quiet "Connect…" while `provider` can't take a message yet: it selects
 *  that provider in the Providers group below. Nothing while the page is only being read
 *  for the search, when nothing has been checked. */
export function Connect({
  t,
  provider,
  children,
}: {
  t: Strings;
  provider: string;
  children?: ReactNode;
}) {
  const catalog = useProviderCatalog();
  const indexing = useSettingsIndexing();
  const { connected } = useConnectedProviders(
    catalog,
    provider,
    undefined,
    !indexing,
  );
  const entry = catalog.find((e) => e.id === provider);
  if (indexing || !entry || isReady(entry, connected[entry.id])) return null;
  return (
    <button
      type="button"
      className="tx-button text-button settings-inline-button"
      onClick={() => showProvider(provider)}
    >
      {children ?? t.modelConnect}
    </button>
  );
}
