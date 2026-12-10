import { within } from "../deadlines";
import { plugins as pluginsIpc } from "../../../platform/ipc";
import { withResources } from "../store/files";
import { written } from "./broker-files";
import {
  postToWebview,
  setWebviewHtml,
  setWebviewTitle,
  webview,
} from "../views/webviews";
import {
  listRefreshed,
  registerListView,
  setListMessage,
  unregisterListView,
} from "../contributions/list-views";
import { setCodeBlockSource } from "../contributions/code-blocks";
import {
  embedRefreshed,
  forgetEmbed,
  setPluginEmbed,
} from "../contributions/embeds";
import { type PluginScope } from "./broker-scope";
import { withParams } from "./api-params";

/**
 * A plugin's calls about what it shows: a webview's page, title and messages,
 * a file editor's file, its list views, a drawn code block's source.
 */
export function viewHandlers(p: PluginScope) {
  const listOf = (id: string) => {
    const m = p.manifest().contributes;
    const declared = [...m.views, ...m.sidebarTabs].find((v) => v.id === id);
    if (!declared || declared.type !== "list")
      throw new Error(`No list ${id} in the manifest.`);
    return id;
  };
  /** One of the plugin's webviews, named by `webview` in each call. */
  const WEBVIEW = { is: "string", what: "webview" } as const;
  return {
    "webview.setHtml": withParams(
      { webview: WEBVIEW, html: "string" },
      async ({ webview: id, html }) => {
        const record = p.ownWebview(id);
        setWebviewHtml(
          record.id,
          await withResources(html, p.id, p.readOwnFile),
        );
      },
    ),
    // A message to a view the user closed meanwhile is no failure of the
    // plugin's: false, as VS Code answers.
    "webview.postMessage": withParams(
      { webview: WEBVIEW, message: "unknown" },
      ({ webview: id, message }) => {
        if (!webview(id)) return false;
        const record = p.ownWebview(id);
        postToWebview(record.id, message);
        return true;
      },
    ),
    "webview.setTitle": withParams(
      { webview: WEBVIEW, title: "string" },
      ({ webview: id, title }) => {
        const record = p.ownWebview(id);
        setWebviewTitle(record.id, title);
      },
    ),
    "webview.readFile": withParams({ webview: WEBVIEW }, ({ webview: id }) => {
      const record = p.ownWebview(id);
      if (!record.resource) throw new Error("This view shows no file.");
      return pluginsIpc.readResource(p.id, record.resource);
    }),
    "webview.writeFile": withParams(
      { webview: WEBVIEW, text: "string" },
      ({ webview: id, text }) => {
        const record = p.ownWebview(id);
        if (!record.resource) throw new Error("This view shows no file.");
        return written(
          record.resource,
          pluginsIpc.writeResource(p.id, record.resource, text),
        );
      },
    ),
    "views.registerList": withParams(
      {
        view: "string",
        select: "boolean?",
        check: "boolean?",
        move: "boolean?",
        filterPlaceholder: "string?",
        emptyText: "string?",
      },
      ({ view, select, check, move, filterPlaceholder, emptyText }) => {
        registerListView(p.id, listOf(view), {
          select: select === true,
          check: check === true,
          move: move === true,
          filterPlaceholder,
          emptyText,
        });
      },
    ),
    "views.unregisterList": withParams({ view: "string" }, ({ view }) => {
      unregisterListView(p.id, listOf(view));
    }),
    "views.listRefresh": withParams({ view: "string" }, ({ view }) => {
      listRefreshed(p.id, listOf(view));
    }),
    "views.listMessage": withParams(
      { view: "string", text: "string?" },
      ({ view, text }) => {
        setListMessage(p.id, listOf(view), text ?? "");
      },
    ),
    "views.registerEmbed": withParams({ id: "string" }, ({ id: name }) => {
      const declared = p
        .manifest()
        .contributes.embeds.find((e) => e.id === name);
      if (!declared) throw new Error(`No embed ${name} in the manifest.`);
      setPluginEmbed(p.id, name, declared.targets, (target, signal) =>
        p.request(
          "$provideEmbed",
          { id: name, target },
          { ...within("embed"), signal },
        ),
      );
    }),
    "views.unregisterEmbed": withParams({ id: "string" }, ({ id }) => {
      forgetEmbed(p.id, id);
    }),
    "views.embedRefresh": () => {
      embedRefreshed(p.id);
    },
    "codeBlock.setSource": withParams(
      { webview: WEBVIEW, source: "string" },
      ({ webview: id, source }) => {
        const record = p.ownWebview(id);
        return setCodeBlockSource(record.id, source);
      },
    ),
  };
}
