import { createElement } from "react";
import { registerSidebarTab } from "../../../ui/registry/sidebar-tabs";
import { addCodeLanguage } from "../../../editor/extension-points";
import {
  PluginListPane,
  PluginTabIcon,
  PluginWebviewPanel,
} from "../views/plugin-views";
import { readPluginFile } from "../store/files";
import { addCodeBlockLanguage } from "./code-blocks";
import { claim, ownedClaims } from "./owners";
import type { ContributionKind } from "./contribution-kinds";

// What a manifest draws in the window: its sidebar tabs, code blocks and
// languages, what it owns, its floating views.

const sidebarTabs: ContributionKind = ({ id, record, manifest, text }) =>
  manifest.contributes.sidebarTabs.map((tab) =>
    registerSidebarTab({
      id: tab.id,
      label: () => text(tab.title),
      Icon: () =>
        createElement(PluginTabIcon, {
          plugin: id,
          origin: record.origin,
          icon: tab.icon,
        }),
      Panel: () =>
        tab.type === "list"
          ? createElement(PluginListPane, {
              plugin: id,
              view: tab.id,
              className: "plugin-list-sidebar",
            })
          : createElement(PluginWebviewPanel, {
              plugin: id,
              view: tab.id,
              kind: "sidebar",
            }),
    }),
  );

const codeBlocks: ContributionKind = ({ id, manifest }) =>
  manifest.contributes.codeBlocks.map((block) =>
    addCodeBlockLanguage(
      block.language,
      id,
      block.frame,
      block.size,
      block.zoom,
      block.width,
    ),
  );

/** Only the names now: the grammar is read when a block first uses one. */
const codeLanguages: ContributionKind = ({ id, record, manifest }) =>
  manifest.contributes.codeLanguages.map((language) =>
    addCodeLanguage({
      id: language.id,
      aliases: language.aliases,
      load: () =>
        readPluginFile(id, record.origin, language.path).then((bytes) =>
          new TextDecoder().decode(bytes),
        ),
    }),
  );

const claims: ContributionKind = ({ id, manifest }) =>
  ownedClaims(manifest.contributes).map((key) => claim(key, id));

/** Floating views left open last time open again; turned off, they go.
 *  Their code loads only for a plugin that has some. */
const floatingViews: ContributionKind = ({ id, manifest, text }) => {
  const floating = manifest.contributes.floatingViews;
  if (!floating.length) return [];
  const views = import("../views/floating-views");
  void views.then((m) =>
    m.reopenFloating(id, floating, text, manifest.icon ?? null),
  );
  return [() => void views.then((m) => m.closeFloatingOf(id))];
};

export const VIEW_KINDS: readonly ContributionKind[] = [
  sidebarTabs,
  codeBlocks,
  codeLanguages,
  claims,
  floatingViews,
];
