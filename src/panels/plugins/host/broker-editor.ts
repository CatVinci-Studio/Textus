import { addSlashItems, blockTypeList } from "../contributions/slash-commands";
import { isRecord } from "../../../platform/utils/is-record";
import { fill } from "../../../platform/i18n/fill";
import {
  addOutlineProvider,
  removeOutlineProvider,
} from "../contributions/outline-providers";
import {
  addPasteHandler,
  pastePattern,
  removePasteHandler,
} from "../contributions/paste-handlers";
import {
  addDropHandler,
  dropMatch,
  removeDropHandler,
  type DroppedFileInfo,
} from "../contributions/drop-handlers";
import { resolveBlockEdit } from "../../../editor/markdown/doc-blocks";
import type { EditProposal } from "../../ai/types";
import {
  EDIT_ACTIONS,
  type EditAction,
} from "../../../editor/markdown/edit-actions";
import {
  keyHolder,
  releaseKeys,
  setKeyCapture,
} from "../contributions/editor-input";
import { runEditorOp, type EditorOp } from "../contributions/editor-ops";
import { outlineOf } from "../contributions/status-items";
import { getActiveDocument, type ActiveDocumentAccess } from "../app-bridge";
import {
  addHoverProvider,
  removeHoverProvider,
  type HoverCard,
} from "../contributions/hover-providers";
import {
  addDecorationProvider,
  removeDecorationProvider,
  type PluginDecoration,
} from "../contributions/decorations";
import { addSyntax, removeSyntaxes } from "../contributions/syntax";
import {
  addDiagnosticProvider,
  removeDiagnosticProviders,
  type PluginDiagnostic,
} from "../contributions/diagnostics";
import { type Params, type PluginScope } from "./broker-scope";
import { readParams, withParams } from "./api-params";
import { FILE_RELOADED_EVENT } from "../../../platform/utils/events";
import { showNotice } from "../../../ui/controls/notices";
import { logPluginMessage } from "../store/plugin-log";
import { emitPluginEvent } from "../app-bridge";

// The document in front read again from disk: plugins hear its new text
// came from there. Its editor remounts, so it reports no change itself.
window.addEventListener(FILE_RELOADED_EVENT, (e) => {
  const path = (e as CustomEvent<string>).detail;
  if (getActiveDocument()?.path === path)
    emitPluginEvent("documentChange", { path, source: "disk" });
});

let proposalCounter = 0;

/** Plugins already told this session that another has the keyboard. */
const toldKeysTaken = new Set<string>();

/** One way of typing at a time: the later plugin is refused, told once. */
function keysTaken(p: PluginScope) {
  const holder = keyHolder();
  if (!holder) return;
  logPluginMessage(p.id, "warn", `The keyboard is held by ${holder.id}.`);
  if (toldKeysTaken.has(p.id)) return;
  toldKeysTaken.add(p.id);
  showNotice(
    fill(p.t().pluginKeysTaken, { name: p.name(), holder: holder.name }),
    { tone: "warning" },
  );
}

/** One change of editor.edit's or editor.propose's. */
const CHANGE = {
  action: "unknown",
  text: "string?",
  anchor: "string?",
  block: "string?",
  lastBlock: "string?",
} as const;

/** A change as the runtime sends it, placed by block ids against the
 *  document as it is now, as Textus AI's edits are. */
function editOf(
  doc: ActiveDocumentAccess,
  change: unknown,
  reason?: string,
): EditProposal {
  if (!isRecord(change)) throw new Error("A change is { action, ... }.");
  const c = readParams(CHANGE, change);
  const action = (c.action ?? "insert_at_cursor") as EditAction;
  if (!EDIT_ACTIONS.includes(action))
    throw new Error(`No edit action ${String(action)}.`);
  const { text, anchor, block } = c;
  const target = block
    ? resolveBlockEdit(
        doc.blocks(),
        {
          action,
          block,
          lastBlock: c.lastBlock,
          anchor,
          text: text ?? "",
        },
        true,
      )
    : null;
  if (block && !target)
    throw new Error(
      `No block ${block} in the document now, or its words aren't in it once.`,
    );
  return {
    action,
    text,
    ...(target ? { ...target, action: target.action as EditAction } : {}),
    ...(reason ? { reason } : {}),
  };
}

/**
 * A plugin's calls on the document in front: reading it, changing it at once
 * or as a proposal, going to a place in it, and what it adds while the user
 * types (hover cards, marks, the keyboard).
 */
/** The block types each plugin registered, each with what takes it away. */
const registeredBlockTypes = new Map<string, Map<string, () => void>>();

export function editorHandlers(p: PluginScope) {
  const blockTypes =
    registeredBlockTypes.get(p.id) ??
    registeredBlockTypes.set(p.id, new Map()).get(p.id)!;
  // Each call's permission is checked before it runs (api-permissions.ts).
  const doc = getActiveDocument;
  const open = () => {
    const d = doc();
    if (!d) throw new Error("No document is open.");
    return d;
  };
  return {
    "editor.getPath": () => doc()?.path ?? null,
    "editor.getText": () => doc()?.text() ?? null,
    "editor.getSelection": () => doc()?.selection() ?? null,
    "editor.getCursor": () => {
      const d = doc();
      const head = d?.cursor()?.head;
      return d?.path && head ? { path: d.path, ...head } : null;
    },
    "editor.getBlocks": () => doc()?.blocks() ?? null,
    "editor.getOutline": () => {
      const text = doc()?.text();
      return text === undefined ? null : outlineOf(text);
    },
    "editor.edit": withParams({ changes: "unknown" }, ({ changes }) => {
      const d = open();
      const list = Array.isArray(changes) ? changes : [changes];
      return d.edit(list.map((change) => editOf(d, change)));
    }),
    "editor.propose": withParams(
      { change: "unknown", reason: "string?" },
      ({ change, reason }) => {
        const d = open();
        return d.propose(
          `plugin-${p.id}-${++proposalCounter}`,
          editOf(d, change, `${p.name()}${reason ? `: ${reason}` : ""}`),
        );
      },
    ),
    "editor.reveal": withParams(
      {
        location: {
          object: {
            line: "number?",
            heading: "string?",
            block: "string?",
            text: "string?",
          },
        },
      },
      ({ location }) => {
        const d = getActiveDocument();
        if (!d || !location) return false;
        return d.reveal(location);
      },
    ),
    "editor.registerPasteHandler": withParams(
      { id: "string", pattern: "string" },
      ({ id, pattern }) =>
        addPasteHandler(p.id, id, pastePattern(pattern), (text, options) =>
          p.request<string | null>("$providePaste", { id, text }, options),
        ),
    ),
    "editor.unregisterPasteHandler": withParams({ id: "string" }, ({ id }) =>
      removePasteHandler(p.id, id),
    ),
    "editor.registerDropHandler": withParams(
      { id: "string", match: "unknown" },
      ({ id, match }) =>
        addDropHandler(p.id, id, dropMatch(match), (file, options) =>
          p.request<string | null>(
            "$provideDrop",
            { id, file: file satisfies DroppedFileInfo },
            options,
          ),
        ),
    ),
    "editor.unregisterDropHandler": withParams({ id: "string" }, ({ id }) =>
      removeDropHandler(p.id, id),
    ),
    "editor.registerOutline": () =>
      addOutlineProvider(p.id, (blocks, options) =>
        p.request<unknown>("$provideOutline", { blocks }, options),
      ),
    "editor.unregisterOutline": () => removeOutlineProvider(p.id),
    "editor.blockTypes": () => blockTypeList(),
    "editor.registerBlockType": withParams(
      { id: "string", label: "string", keywords: "string?" },
      ({ id: type, label, keywords }) => {
        blockTypes.get(type)?.();
        blockTypes.set(
          type,
          addSlashItems(
            p.id,
            [
              {
                label,
                detail: p.name(),
                keywords,
                shown: () => true,
                run: () =>
                  void p
                    .request("$insertBlockType", { id: type })
                    .catch(() => {}),
              },
            ],
            `${p.id}#${type}`,
          ),
        );
      },
    ),
    "editor.unregisterBlockType": withParams({ id: "string" }, ({ id }) => {
      blockTypes.get(id)?.();
      blockTypes.delete(id);
    }),
    "editor.registerHover": () => {
      addHoverProvider(
        p.id,
        (target, options) =>
          p.request<HoverCard | null>("$provideHover", { target }, options),
        p.manifest().contributes.hovers.length > 0,
      );
    },
    "editor.unregisterHover": () => removeHoverProvider(p.id),
    "editor.registerDecorations": () => {
      addDecorationProvider(p.id, (blocks, all, path, options) =>
        p.request<PluginDecoration[]>(
          "$decorate",
          { blocks, document: { blocks: all, path } },
          options,
        ),
      );
    },
    "editor.unregisterDecorations": () => removeDecorationProvider(p.id),
    "editor.registerDiagnostics": withParams(
      { id: "string" },
      ({ id: name }) => {
        addDiagnosticProvider(`${p.id}\n${name}`, {
          plugin: p.id,
          name: p.name(),
          ask: (blocks, all, path, options) =>
            p.request<PluginDiagnostic[]>(
              "$diagnose",
              { id: name, blocks, document: { blocks: all, path } },
              options,
            ),
        });
      },
    ),
    "editor.unregisterDiagnostics": withParams({ id: "unknown" }, ({ id }) =>
      removeDiagnosticProviders((key) => key === `${p.id}\n${String(id)}`),
    ),
    "editor.registerSyntax": withParams(
      {
        id: "string",
        pattern: "string",
        flags: "string?",
        style: "string",
        tone: "string?",
      },
      ({ id: name, pattern, flags, style, tone }) => {
        const added = addSyntax(`${p.id}\n${name}`, {
          pattern,
          flags: flags ?? "",
          style,
          tone,
        });
        if (!added)
          throw new Error(
            `syntax "${name}": a pattern that matches some text, and a style Textus has`,
          );
      },
    ),
    "editor.unregisterSyntax": withParams({ id: "unknown" }, ({ id }) =>
      removeSyntaxes((key) => key === `${p.id}\n${String(id)}`),
    ),
    "editor.captureKeys": (capture: Params | null) => {
      const held = setKeyCapture(
        p.id,
        capture && {
          mode: capture.mode === "all" ? "all" : "some",
          keys: Array.isArray(capture.keys) ? capture.keys.map(String) : [],
        },
        (key) => p.event("editorKey", key),
        p.name(),
      );
      if (!held && capture) keysTaken(p);
      return held;
    },
    "editor.exec": (op: EditorOp) => {
      return runEditorOp(p.id, op);
    },
  };
}

/** A plugin stopped: what it added to the editor goes. */
export function stopPluginEditor(plugin: string): void {
  releaseKeys(plugin);
  removeHoverProvider(plugin);
  removeDecorationProvider(plugin);
  removeDiagnosticProviders((_key, provider) => provider.plugin === plugin);
  removeSyntaxes((key) => key.startsWith(`${plugin}\n`));
  for (const remove of registeredBlockTypes.get(plugin)?.values() ?? [])
    remove();
  registeredBlockTypes.delete(plugin);
}
