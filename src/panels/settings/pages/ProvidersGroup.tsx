import { useEffect, useRef, useState } from "react";
import type { SettingsPageProps } from "./types";
import { orderProviders } from "../../ai/provider-order";
import { scrollBehavior } from "../../../ui/motion/motion";
import type { ProviderCatalogEntry } from "../../ai/provider-catalog";
import { useProviderCatalog } from "../../ai/provider-catalog";
import { ProviderLogo } from "../../ai/provider-logos/ProviderLogo";
import type { Strings } from "../../../platform/i18n/strings";
import {
  localizedLabel,
  type ConnectedState,
} from "../../ai/provider-connection";
import { useSettingsConnected } from "../sections/provider-connection";
import { ProviderAuthPanel } from "../sections/provider-auth";
import { CustomProviderPanel } from "../sections/custom-provider";
import { ModelListRow, useModelListShown } from "../sections/agent";
import { SettingsGroup } from "./SettingsGroup";
import { SettingRow } from "../sections/controls";
import "./providers-page.css";
import { useProviderAsk } from "../../../ui/registry/provider-target";
import { ChevronIcon } from "../../../ui/controls/icons";
import { PlusIcon } from "../../../ui/controls/icons";
import { isCustomEntry, useCustomEndpoints } from "../../ai/custom-endpoints";
import { canSignInToProviders } from "../../../platform/capabilities";
import { InAppProviders } from "../sections/in-app-providers";

/** What the list has picked to add a custom endpoint, in place of an id. */
const NEW_ENDPOINT = "";

/**
 * The Providers group of Settings › Textus AI › Models: every provider in a
 * list - connected hosted ones first, the local ones after them, each with
 * its state - and beside it the one picked: how to sign in or its key, its
 * address, and its models; the user's own endpoints at the end. Which
 * provider each use takes is chosen in "Models in use" above; picking one
 * here changes none of that, but a provider just connected offers itself for
 * the chat. On a phone the list and the detail are two screens, as the app's
 * other list and detail pages are.
 */
export function ProvidersGroup({
  t,
  settings,
  setSettings,
  phone,
}: SettingsPageProps) {
  const catalog = useProviderCatalog();
  // A phone starts on the list; the others on the chat's provider.
  const [picked, setPicked] = useState<string | null>(
    phone ? null : settings.aiProvider,
  );
  const { connected, refreshConnected } = useSettingsConnected(
    catalog,
    settings.aiProvider,
  );
  // "Connect…" on a model row, or the deep link `providers`: scroll here,
  // and select the provider named, if any.
  const [ask, consume] = useProviderAsk();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ask) return;
    if (ask.provider) setPicked(ask.provider);
    box.current
      ?.closest(".settings-group")
      ?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
    consume();
  }, [ask, consume]);
  if (!canSignInToProviders)
    return (
      <SettingsGroup title={t.providersGroup}>
        <InAppProviders t={t} catalog={catalog} />
      </SettingsGroup>
    );
  const adding = picked === NEW_ENDPOINT;
  const entry =
    adding || picked === null
      ? undefined
      : (catalog.find((e) => e.id === picked) ?? catalog[0]);
  const ordered = orderProviders(catalog, (e) => isSetUp(connected[e.id]));
  const showList = !phone || picked === null;
  const showDetail = !!(entry || adding);
  return (
    <SettingsGroup title={t.providersGroup}>
      <div ref={box} className="providers-page" data-phone={phone || undefined}>
        {showList && (
          <div className="providers-list">
            {ordered.map((e) => (
              <button
                key={e.id}
                type="button"
                className="tx-list-item providers-item"
                aria-current={e.id === entry?.id || undefined}
                onClick={() => setPicked(e.id)}
              >
                <ProviderLogo id={e.id} label={localizedLabel(e, t)} />
                <span className="tx-truncate providers-item-name">
                  {localizedLabel(e, t)}
                </span>
                {/* Set up by the user: a key or an account. A provider that
                    needs neither (a local Ollama) shows nothing it can't
                    know. */}
                {!e.keyOptional && (
                  <span className="providers-item-state">
                    {connected[e.id]?.oauth
                      ? t.providerStateOauth
                      : connected[e.id]?.apiKey
                        ? t.providerStateKey
                        : t.providerStateNone}
                  </span>
                )}
              </button>
            ))}
            {/* The user's own endpoints are listed above with the rest. */}
            <button
              type="button"
              className="tx-list-item providers-item"
              aria-current={adding || undefined}
              onClick={() => setPicked(NEW_ENDPOINT)}
            >
              <span className="provider-logo" aria-hidden="true">
                <PlusIcon />
              </span>
              <span className="tx-truncate providers-item-name">
                {t.customEndpointAdd}
              </span>
            </button>
          </div>
        )}
        {showDetail && (
          <div className="providers-detail-wrap">
            {phone && (
              <button
                type="button"
                className="tx-button text-button providers-back"
                onClick={() => setPicked(null)}
              >
                <ChevronIcon className="providers-back-icon" />
                {t.providersGroup}
              </button>
            )}
            <ProviderDetail
              key={entry?.id ?? NEW_ENDPOINT}
              t={t}
              entry={entry}
              connected={entry && connected[entry.id]}
              chatProvider={settings.aiProvider}
              onUseForChat={(id) => setSettings({ aiProvider: id })}
              onStatusChange={() => entry && refreshConnected(entry)}
              onPicked={(id) => setPicked(id ?? catalog[0]?.id ?? null)}
            />
          </div>
        )}
      </div>
    </SettingsGroup>
  );
}

const isSetUp = (state?: ConnectedState) => !!(state?.oauth || state?.apiKey);

/** One provider: its name and state, how it is reached, its models. With
 *  no `entry`, a custom endpoint being added. */
function ProviderDetail({
  t,
  entry,
  connected,
  chatProvider,
  onUseForChat,
  onStatusChange,
  onPicked,
}: {
  t: Strings;
  entry?: ProviderCatalogEntry;
  connected?: ConnectedState;
  /** The provider the chat takes now. */
  chatProvider: string;
  onUseForChat: (id: string) => void;
  onStatusChange: () => void;
  /** Moves the list to an endpoint just saved, or off one removed. */
  onPicked: (id: string | null) => void;
}) {
  const custom = !entry || isCustomEntry(entry);
  // Its state is said on its sign-in row; one with nothing to sign in to
  // says it here instead.
  const status =
    entry?.keyOptional && !custom ? t.providerNoKeyRequired : undefined;
  const listShown = useModelListShown(entry?.id ?? NEW_ENDPOINT);
  const endpoint = useCustomEndpoints().find((e) => e.id === entry?.id);
  // Just connected here, and the chat is on another provider: offered once,
  // for the chat to take it.
  const setUp = isSetUp(connected);
  const wasSetUp = useRef(setUp);
  const [offer, setOffer] = useState(false);
  useEffect(() => {
    if (setUp && !wasSetUp.current) setOffer(true);
    wasSetUp.current = setUp;
  }, [setUp]);
  const offered = offer && setUp && !!entry && entry.id !== chatProvider;
  return (
    <div className="providers-detail">
      {offered && entry && (
        <SettingsGroup>
          <SettingRow label={localizedLabel(entry, t)}>
            <button
              type="button"
              className="tx-button text-button settings-inline-button"
              onClick={() => onUseForChat(entry.id)}
            >
              {t.providerUseForChat}
            </button>
          </SettingRow>
        </SettingsGroup>
      )}
      <SettingsGroup title={status}>
        {custom || !entry ? (
          <CustomProviderPanel
            t={t}
            endpoint={endpoint}
            onSaved={onPicked}
            onRemoved={() => onPicked(null)}
          />
        ) : (
          <ProviderAuthPanel
            t={t}
            entry={entry}
            connected={connected}
            onStatusChange={onStatusChange}
          />
        )}
      </SettingsGroup>
      {listShown && entry && !custom && (
        <SettingsGroup title={t.providerModelsGroup}>
          <ModelListRow t={t} provider={entry.id} />
        </SettingsGroup>
      )}
      <p className="providers-note">{t.providerKeysLocal}</p>
    </div>
  );
}
