import type { Strings } from "../../../platform/i18n/strings";
import type { ProviderCatalogEntry } from "../../ai/provider-catalog";
import { ProviderLogo } from "../../ai/provider-logos/ProviderLogo";
import { localizedLabel } from "../../ai/provider-connection";
import { isCustomEntry } from "../../ai/custom-endpoints";
import { InAppOnly } from "../../../ui/controls/InAppOnly";

/** Accounts first (ChatGPT's leads the catalog), then the keyed ones. */
const byAccount = (e: ProviderCatalogEntry) =>
  e.auth.includes("oauth") ? 0 : 1;

/**
 * The playground's Providers: every hosted provider, and an endpoint of
 * one's own, as a row saying signing in is the app's. A sign-in comes back
 * to a local port and a key is kept by the system; a web page has neither.
 */
export function InAppProviders({
  t,
  catalog,
}: {
  t: Strings;
  catalog: readonly ProviderCatalogEntry[];
}) {
  const hosted = catalog
    .filter((e) => !e.local && !isCustomEntry(e))
    .sort((a, b) => byAccount(a) - byAccount(b));
  return (
    <div className="providers-list">
      {hosted.map((e) => (
        <div key={e.id} className="tx-list-item providers-item">
          <ProviderLogo id={e.id} label={localizedLabel(e, t)} />
          <span className="tx-truncate providers-item-name">
            {localizedLabel(e, t)}
          </span>
          <InAppOnly t={t} />
        </div>
      ))}
      <div className="tx-list-item providers-item">
        <span className="tx-truncate providers-item-name">
          {t.customEndpointAdd}
        </span>
        <InAppOnly t={t} />
      </div>
    </div>
  );
}
