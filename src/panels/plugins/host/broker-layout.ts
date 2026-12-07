import { grants } from "../grants";
import type { PluginTabInfo } from "../app-bridge";
import { mayOpen } from "../may-open";
import { emitToThisWindow } from "../../../platform/menu-events";
import {
  SHOW_SIDEBAR_TAB_EVENT,
  sendAppEvent,
} from "../../../platform/utils/events";
import { links, plugins as pluginsIpc } from "../../../platform/ipc";
import { splitLayout } from "../../../ui/layout/store";
import { panesOf } from "../../../ui/layout/tree";
import { getWindowAccess, type PluginLocation } from "../app-bridge";
import { localize } from "../store/manifest";
import {
  closeFloating,
  floatingSide,
  openFloatingViews,
  showContribution,
} from "../views/floating-views";
import { webPageUrl } from "../views/web-page-url";
import { panelsState } from "../panels-state";
import { whereOf, type PluginScope } from "./broker-scope";
import { withParams, type ParamsOf } from "./api-params";

/** A location as the runtime sends it. */
const LOCATION = {
  object: {
    path: "string",
    line: "number?",
    heading: "string?",
    block: "string?",
    text: "string?",
    page: "number?",
    fragment: "string?",
  },
  invalid: "A location is { path, ... }.",
} as const;

const finite = (x: number | undefined) =>
  x !== undefined && Number.isFinite(x) ? x : undefined;

/** A checked location with its numbers finite. */
function locationOf(
  value: ParamsOf<{ location: typeof LOCATION }>["location"],
): PluginLocation {
  return { ...value, line: finite(value.line), page: finite(value.page) };
}

/**
 * A plugin's calls about tabs and panes: opening a file, a view, a web page or
 * a new document, and what the window shows. Opening a file needs files.read,
 * except the file a view of the plugin's already shows.
 */
/** A tab as plugin `id` may see it: what file or page it shows, and its
 *  name, only with a permission to read documents - its own views always. */
export function seenBy<T extends PluginTabInfo | null>(
  id: string,
  granted: readonly string[],
  tab: T,
): T {
  if (!tab || tab.plugin === id) return tab;
  const reads =
    grants(granted, "files.read") || granted.includes("editor.read");
  return reads ? tab : { ...tab, path: null, title: "" };
}

export function layoutHandlers(p: PluginScope) {
  const access = () => {
    const w = getWindowAccess();
    if (!w) throw new Error("The window isn't ready.");
    return w;
  };
  return {
    "layout.open": withParams(
      { location: LOCATION, where: "unknown", asDocument: "boolean?" },
      ({ location, where, asDocument }) => {
        const place = locationOf(location);
        if (!mayOpen(p.id, p.info.granted, p.folder(), place.path))
          throw new Error("Only its own files and the folder's open.");
        const { path, ...rest } = place;
        access().openFile(path, {
          place: rest,
          asDocument: asDocument === true,
          where: whereOf(where),
        });
      },
    ),
    "layout.openView": withParams(
      { view: "string", where: "unknown", title: "string?", state: "unknown" },
      ({ view: id, where, title, state }) => {
        const declared = p
          .manifest()
          .contributes.views.find((v) => v.id === id);
        if (!declared) throw new Error(`No view ${id} in the manifest.`);
        access().openPluginTab(
          {
            plugin: p.id,
            view: id,
            kind: declared.type === "list" ? "list" : "view",
            title:
              title ??
              localize(p.manifest(), declared.title, p.deps.language()),
            state,
          },
          whereOf(where),
        );
      },
    ),
    // The plugin's own page - its settings, version, permissions - in its
    // tab: where a form that has no place in a sidebar goes.
    "layout.openSettings": () => {
      emitToThisWindow("menu-plugin-command", `plugin-settings:${p.id}`);
    },
    // A sidebar tab - any plugin's, or Files and Outline - shown.
    "layout.showSidebarTab": withParams({ id: "string" }, ({ id }) => {
      sendAppEvent(SHOW_SIDEBAR_TAB_EVENT, id);
    }),
    "layout.openWebPage": withParams(
      { url: "string", where: "unknown", title: "string?" },
      async ({ url, where, title }) => {
        const address = webPageUrl(url);
        if (!address) throw new Error("Only an https:// page opens in a tab.");
        const host = new URL(address).hostname;
        // Rust holds the plugin's requests to its grants; a page is held to
        // the same rule there, not to a copy of it here.
        if (!(await pluginsIpc.urlAllowed(p.id, address)))
          throw new Error(`${p.id} was not granted network:${host}.`);
        access().openPluginTab(
          {
            plugin: p.id,
            view: "web",
            kind: "web",
            resource: address,
            title: title ?? host,
          },
          whereOf(where),
        );
      },
    ),
    "layout.openUntitled": withParams(
      { text: "string", where: "unknown", title: "string?" },
      ({ text, where, title }) =>
        access().openUntitled(text, title, whereOf(where)),
    ),
    "layout.openExternal": withParams({ url: "string" }, ({ url: address }) => {
      if (!/^https?:\/\//i.test(address))
        throw new Error("Only web links open in the browser.");
      return links.openWebLink(address);
    }),
    "layout.openFloating": withParams(
      { view: "string" },
      async ({ view: id }) => {
        const declared = p
          .manifest()
          .contributes.floatingViews.find((v) => v.id === id);
        if (!declared)
          throw new Error(`No floating view ${id} in the manifest.`);
        await showContribution(
          p.id,
          declared,
          localize(p.manifest(), declared.title, p.deps.language()),
          p.manifest().icon ?? null,
        );
      },
    ),
    "layout.closeFloating": withParams({ view: "string" }, ({ view: id }) => {
      if (openFloatingViews().some((v) => v.view === id && v.plugin === p.id))
        closeFloating(id);
    }),
    "layout.floatingViews": () =>
      openFloatingViews()
        .filter((v) => v.plugin === p.id)
        .map((v) => ({
          view: v.view,
          open: true,
          visible: !v.folded,
          place: v.place,
          side: floatingSide(v),
        })),
    "layout.activeTab": () =>
      seenBy(p.id, p.info.granted, access().activeTab()),
    "layout.tabs": () =>
      access()
        .tabs()
        .map((tab) => seenBy(p.id, p.info.granted, tab)),
    "layout.panels": () => panelsState(),
    "layout.split": () => {
      // The outermost way the panes run, and each pane's tab in front.
      const layout = splitLayout();
      return layout
        ? {
            direction: layout.root.direction,
            panes: panesOf(layout.root).map((p) => p.front),
          }
        : { direction: null, panes: [] };
    },
  };
}
