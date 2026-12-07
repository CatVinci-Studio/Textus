import { pluginPlatform } from "../plugin-platform";
import { pluginWhenKeys } from "./plugin-when-keys";
import { registerCommand, runCommand } from "../../../shell/registry/commands";
import { registerEditorMenuItems } from "../../../editor/editor-menu-items";
import { showMessage } from "../../../ui/controls/app-dialog";
import { currentStrings } from "../../../platform/i18n/current";
import { explainError } from "../../../platform/utils/error-explain";
import { basename, extname } from "../../../platform/utils/path";
import { getActiveDocument, getWindowAccess } from "../app-bridge";
import {
  registerContextItems,
  type ContextMenuPlace,
} from "../../../shell/registry/context-menu-items";
import { localize } from "../store/manifest";
import { type MenuContribution } from "../store/manifest-types";
import { evaluateWhen, type WhenContext } from "./when";
import { addSlashItems, askBlockMenu } from "./slash-commands";
import { snippetItem } from "./snippets";
import { pluginKey } from "./plugin-keys";
import { addAgents } from "./agents";
import type { ContributionKind } from "./contribution-kinds";

// A manifest's commands, and the places that offer them.

/** The keys a menu item's `when` reads, as the window is now. */
function whenContext(extra: WhenContext = {}): WhenContext {
  const doc = getActiveDocument();
  const path = (extra.resourcePath as string | undefined) ?? doc?.path ?? null;
  return {
    documentOpen: !!doc,
    editorHasSelection: !!doc && doc.selection().text.length > 0,
    folderOpen: !!getWindowAccess()?.rootPath(),
    fileExtension: path ? extname(path).toLowerCase() : undefined,
    resourceFilename: path ? basename(path) : undefined,
    // As plugins are told the system (an iPad reports itself as a Mac).
    isMac: pluginPlatform() === "macos",
    ...pluginWhenKeys(),
    ...extra,
  };
}

const commands: ContributionKind = ({ id, manifest, text, deps }) => {
  const { keybindings } = manifest.contributes;
  return manifest.contributes.commands.map((command) =>
    registerCommand({
      id: command.command,
      title: () => text(command.title),
      shortcut: pluginKey(
        { id, name: text(manifest.name) },
        { id: command.command, title: text(command.title) },
        keybindings.find((k) => k.command === command.command)?.key,
      ),
      run: (...args) =>
        command.runs
          ? runCommand(command.runs.command, command.runs.args)
          : void deps.runPluginCommand(id, command.command, args).catch((err) =>
              showMessage(explainError(err, currentStrings()), {
                title: text(manifest.name),
                tone: "error",
              }),
            ),
    }),
  );
};

const editorMenu: ContributionKind = ({ manifest, titleOf }) => {
  const items = manifest.contributes.menus["editor/context"] ?? [];
  if (!items.length) return [];
  return [
    registerEditorMenuItems(({ selectedText }) =>
      items
        .filter((item) =>
          evaluateWhen(
            item.when,
            whenContext({ editorHasSelection: !!selectedText }),
          ),
        )
        .map((item) => ({
          label: titleOf(item.command),
          onSelect: () => runCommand(item.command),
        })),
    ),
  ];
};

const blockMenu: ContributionKind = ({ id, manifest }) =>
  manifest.contributes.blockMenu ? [askBlockMenu(id)] : [];

const slashMenu: ContributionKind = ({ id, manifest, text, titleOf }) => {
  const items = manifest.contributes.menus["editor/slash"] ?? [];
  if (!items.length) return [];
  const { commands } = manifest.contributes;
  return [
    addSlashItems(
      id,
      items.map((item) => ({
        label: titleOf(item.command),
        detail: text(manifest.name),
        keywords: localize(
          manifest,
          commands.find((c) => c.command === item.command)?.title ?? "",
          "en",
        ),
        shown: () => evaluateWhen(item.when, whenContext()),
        run: () => runCommand(item.command),
      })),
    ),
  ];
};

const snippets: ContributionKind = ({ id, manifest, text }) =>
  manifest.contributes.snippets.length
    ? [
        addSlashItems(
          `${id}#snippets`,
          manifest.contributes.snippets.map((snippet) =>
            snippetItem(snippet, text, text(manifest.name)),
          ),
        ),
      ]
    : [];

const PLACES: ContextMenuPlace[] = [
  "file/context",
  "tab/context",
  "view/title",
  "floating/context",
];

const contextMenus: ContributionKind = ({ id, manifest, titleOf }) =>
  PLACES.flatMap((place) => {
    const items: MenuContribution[] = manifest.contributes.menus[place] ?? [];
    if (!items.length) return [];
    return [
      registerContextItems(place, (target) =>
        items
          .filter((item) =>
            evaluateWhen(
              item.when,
              whenContext({
                resourcePath: target.path ?? undefined,
                resourceIsFolder: !!target.folder,
                view: target.view,
              }),
            ),
          )
          .map((item) => ({
            label: titleOf(item.command),
            icon: item.icon,
            plugin: id,
            // A file's or a tab's command is given its path.
            onSelect: () =>
              runCommand(item.command, target.path ? [target.path] : []),
          })),
      ),
    ];
  });

const agents: ContributionKind = ({ id, record, manifest, text }) =>
  record.granted.includes("agents") && manifest.contributes.agents.length
    ? [
        addAgents(
          id,
          manifest.contributes.agents.map((a) => ({
            id: a.id,
            name: text(a.name),
            setup: a.setup && text(a.setup),
            provider: a.provider,
            askMode: a.askMode,
            signIn: a.signIn,
          })),
        ),
      ]
    : [];

export const MENU_KINDS: readonly ContributionKind[] = [
  commands,
  editorMenu,
  blockMenu,
  slashMenu,
  snippets,
  contextMenus,
  agents,
];
