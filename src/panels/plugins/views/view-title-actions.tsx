import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react";
import { PluginTabIcon } from "./plugin-tab-icon";
import { Tooltip } from "../../../ui/controls/Tooltip";
import {
  contextItemsVersion,
  contributedContextItems,
  subscribeContextItems,
} from "../../../ui/registry/context-menu-items";
import { pluginRecord } from "../store/plugin-records";

/** Set by the sidebar: a panel with a search row says (true) it puts the
 *  panel's buttons at that row's end, one row for both, instead of the
 *  header's line or a row of their own. */
export const ViewActionsHost = createContext<((held: boolean) => void) | null>(
  null,
);

/** The buttons plugins add over a sidebar view (menus "view/title"). */
export function ViewTitleActions({ view }: { view: string }) {
  useSyncExternalStore(subscribeContextItems, contextItemsVersion);
  const items = contributedContextItems("view/title", { path: null, view });
  if (!items.length) return null;
  return (
    <div className="sidebar-view-actions">
      {items.map((item, i) => {
        const origin = pluginRecord(item.plugin)?.origin;
        return (
          <Tooltip key={`${item.plugin}:${i}`} text={item.label}>
            <button
              className="sidebar-view-action"
              aria-label={item.label}
              onClick={item.onSelect}
            >
              {item.icon && origin ? (
                <PluginTabIcon
                  plugin={item.plugin}
                  origin={origin}
                  icon={item.icon}
                />
              ) : (
                item.label
              )}
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}

/** A sidebar panel's buttons at the end of its search row, where the
 *  sidebar would otherwise give them a row of their own. */
export function SearchRowActions({ view }: { view: string }) {
  const hold = useContext(ViewActionsHost);
  useEffect(() => {
    if (!hold) return;
    hold(true);
    return () => hold(false);
  }, [hold]);
  return hold ? <ViewTitleActions view={view} /> : null;
}
