import { isRecord } from "../../utils/is-record";
import { notesRoot } from "../../files/link-style";
import { setFileBadge } from "../contributions/file-badges";
import { inOpenFolder } from "../may-open";
import { fs, plugins as pluginsIpc, type StoreScope } from "../../platform/ipc";
import { farRelative, isFarUrl } from "../../platform/far-files";
import {
  absoluteIn,
  basename,
  dirname,
  isWithin,
  slashed,
} from "../../utils/path";
import { freeFilePath } from "../../document/autosave-untitled";
import { updateProjectSettings } from "../../storage/project-settings";

/** The folder conventions a plugin may set, each with what it may say. */
const SETTABLE_CONVENTIONS: Record<string, readonly string[]> = {
  linkStyle: ["markdown", "wiki"],
};
import {
  ENTRY_TRASHED_EVENT,
  FILE_WRITTEN_EVENT,
  sendAppEvent,
} from "../../utils/events";
import { fromBase64, toBase64 } from "../store/files";
import {
  beforePluginMove,
  emitPluginEvent,
  getWindowAccess,
  pluginMovedPath,
} from "../app-bridge";
import { globToRegExp, isDocumentPath } from "../workspace/glob";
import { type Frontmatter } from "../../utils/frontmatter";
import { linkRewrite } from "../../files/link-rewrite-lazy";
import { blockIdAt } from "../../files/block-id";
import { setWillExport } from "../contributions/will-export";
import { setWillSave } from "../contributions/will-save";
import { type PluginScope } from "./broker-scope";
import { withParams } from "./api-params";

/** A plugin's write, and the window told once it is on disk: a tab of that
 *  file picks it up, and plugins hear of it. */
export async function written(
  path: string,
  write: Promise<unknown>,
  change: "fileCreate" | "fileChange" = "fileChange",
  /** The plugin's folder, for a path given relative to it. */
  root?: string,
): Promise<void> {
  await write;
  // The window compares whole paths (an embed of the note); plugins hear
  // the path as it was given.
  const full = root ? absoluteIn(root, path) : path;
  sendAppEvent(FILE_WRITTEN_EVENT, full);
  emitPluginEvent(change, { path });
}

/** The folder of a plugin's project place: the plugin's. Null for global,
 *  and with no folder, where the backend keeps a hidden one instead. */
function placeRoot(p: PluginScope, scope: StoreScope): string | null {
  if (scope !== "project") return null;
  p.need("project.data");
  return p.folder();
}

/** A task line split around the character in its box (the index's
 *  reading: a list marker, then `[c]`). */
const TASK_BOX = /^(\s*(?:[-*+]|\d+[.)])\s+\[)[^\]](\][\s\S]*)$/;

/** A token for the version of a document in a tab. */
const TAB_TOKEN = "tab:";

/**
 * A plugin's calls on the open folder, its storage and secrets, the clipboard
 * and the network, each checked against what the user granted. Rust checks
 * the file and network ones again.
 */
export function fileHandlers(p: PluginScope) {
  // files.write is checked before the call runs (api-permissions.ts).
  const write = () => p.root();
  /** Writes `text` to `path` (in its tab if open, else on disk) if it is still
   *  the version `token` names. */
  const writeVersion = async (path: string, text: string, token: string) => {
    const root = write();
    if (token.startsWith(TAB_TOKEN)) {
      const doc = openDocument(root, path);
      return !!doc && doc.replaceText(text, token.slice(TAB_TOKEN.length));
    }
    const ok = await pluginsIpc.fsWriteIf(p.id, root, path, text, token);
    if (ok) await written(path, Promise.resolve(), "fileChange", root);
    return ok;
  };
  const readVersion = async (path: string) => {
    const root = p.root();
    const doc = openDocument(root, path);
    if (doc)
      return { text: doc.text(), token: `${TAB_TOKEN}${doc.revision()}` };
    return pluginsIpc.fsReadVersioned(p.id, root, path);
  };
  /** Changes `path` through its versions until a write goes through. */
  const change = async (path: string, edit: (text: string) => string) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const { text, token } = await readVersion(path);
      const next = edit(text);
      if (next === text) return;
      if (await writeVersion(path, next, token)) return;
    }
    throw new Error(`${path} kept changing while it was written.`);
  };
  const place = (scope: unknown) => placeRoot(p, scope as StoreScope);
  return {
    "files.root": () => p.folder(),
    "files.list": withParams({ path: "string?" }, async ({ path }) => {
      const root = p.root();
      const dir = path || root;
      const entries = await pluginsIpc.fsList(p.id, root, dir);
      return entries.map((e) => ({ ...e, rel: relOf(root, e.path) }));
    }),
    "files.find": withParams({ glob: "string?" }, async ({ glob }) => {
      const root = p.root();
      const index = await fs.indexFolder(root);
      const pattern = glob !== undefined ? globToRegExp(glob) : null;
      return index.files.filter((f) =>
        pattern ? pattern.test(f.rel) : isDocumentPath(f.path),
      );
    }),
    "files.conventions": withParams({ path: "string?" }, ({ path }) =>
      fs.folderConventions(within(p.root(), path)),
    ),
    // How the open folder writes something, kept in its own settings
    // (.textus/settings.json) as Settings' own card keeps it.
    "files.setConvention": withParams(
      { key: "string", value: "unknown" },
      async ({ key: name, value }) => {
        const says = Object.prototype.hasOwnProperty.call(
          SETTABLE_CONVENTIONS,
          name,
        )
          ? SETTABLE_CONVENTIONS[name]
          : null;
        if (!says)
          throw new Error(`${name} isn't a convention a plugin can set.`);
        // Kept in the folder's own settings file: only what Textus reads.
        if (value != null && !says.includes(value as string))
          throw new Error(`${name} is one of: ${says.join(", ")}.`);
        await updateProjectSettings(p.root(), "conventions", (now) => ({
          ...now,
          [name]: value ?? undefined,
        }));
      },
    ),
    // The nearest vault's own file, even above the open folder: settings
    // other apps' plugins keep (bookmarks.json, a plugin's data.json).
    "files.appSettings": withParams(
      { file: "string", app: "string", path: "string?" },
      async ({ app, file: name, path }) => {
        if (!/^([\w-][\w.-]*|plugins\/[\w-][\w.-]*\/data\.json)$/.test(name))
          throw new Error(`${name} isn't a settings file's name.`);
        if (app !== "obsidian") return null;
        const found = await fs.folderConventions(within(p.root(), path));
        const vault = [
          ...found.sources,
          ...(found.detected?.sources ?? []),
        ].find((s) => s.app === "obsidian")?.root;
        if (!vault) return null;
        const text = await pluginsIpc
          .appSettings(p.id, vault, name)
          .catch(() => null);
        if (!text) return null;
        try {
          return JSON.parse(text) as unknown;
        } catch {
          return null;
        }
      },
    ),
    "files.stat": withParams({ path: "string" }, async ({ path }) => {
      const root = p.root();
      const stat = await pluginsIpc.fsStat(p.id, root, path);
      return stat && { ...stat, rel: relOf(root, stat.path) };
    }),
    // Stat only checks it is in the folder: its path is resolved (\\?\ on
    // Windows), the tree's is as the folder was opened.
    // Clearing needs no file: one deleted or renamed still takes its badge off.
    "files.setBadge": withParams(
      { path: "string", badge: "unknown" },
      async ({ path: target, badge }) => {
        const root = p.root();
        if (badge != null && !(await pluginsIpc.fsStat(p.id, root, target)))
          throw new Error(`No file ${target}.`);
        setFileBadge(p.id, absoluteIn(root, target), badge);
      },
    ),
    "files.read": withParams({ path: "string" }, ({ path }) =>
      pluginsIpc.fsRead(p.id, p.root(), path),
    ),
    "files.writeText": withParams(
      { path: "string", text: "string" },
      ({ path: target, text }) =>
        written(
          target,
          pluginsIpc.fsWrite(p.id, write(), target, text),
          "fileChange",
          write(),
        ),
    ),
    "files.write": withParams(
      { path: "string", data: "bytes" },
      ({ path: target, data }) =>
        written(
          target,
          pluginsIpc.fsWrite(p.id, write(), target, toBase64(data), true),
          "fileChange",
          write(),
        ),
    ),
    // `unique`: never over a file - "Note 2.md", "Note 3.md" beside it, as
    // the app names its own new files. Gives the path written.
    "files.create": withParams(
      { path: "string", text: "string?", unique: "boolean?" },
      async ({ path, text, unique }) => {
        let target = path;
        if (unique === true) {
          const root = write();
          const full = absoluteIn(root, target);
          const free = await freeFilePath(dirname(full), basename(full), (at) =>
            pluginsIpc.fsStat(p.id, root, at).then(Boolean, () => false),
          );
          if (!free) throw new Error(`No free name for ${target}.`);
          // As it was given: relative to the folder, or whole.
          target = full === target ? free : relOf(root, free);
        }
        await written(
          target,
          pluginsIpc.fsCreate(p.id, write(), target, text ?? ""),
          "fileCreate",
          write(),
        );
        return target;
      },
    ),
    "files.processRead": withParams({ path: "string" }, ({ path }) =>
      readVersion(path),
    ),
    "files.processWrite": withParams(
      { path: "string", text: "string", token: "string" },
      ({ path, text, token }) => writeVersion(path, text, token),
    ),
    "files.blockId": withParams(
      { path: "string", line: "number?" },
      async ({ path: target, line }) => {
        if (line === undefined || line < 0)
          throw new Error("line must be a line number from 0.");
        let id: string | null = null;
        await change(target, (text) => {
          const found = blockIdAt(text, Math.floor(line));
          id = found?.id ?? null;
          return found?.text ?? text;
        });
        return id;
      },
    ),
    "files.rename": withParams(
      { from: "string", to: "string", updateLinks: "boolean?" },
      async ({ from: source, to: target, updateLinks }) => {
        const root = write();
        // A plugin may name the files from the folder.
        const abs = (path: string) => absoluteIn(root, path);
        await beforePluginMove(abs(source));
        await pluginsIpc.fsRename(p.id, root, source, target);
        sendAppEvent(FILE_WRITTEN_EVENT, abs(source));
        await pluginMovedPath(abs(source), abs(target));
        if (updateLinks !== true) return;
        const [{ documents }, { files }, conventions, linkRoot] =
          await Promise.all([
            pluginsIpc.fsDocuments(p.id, root),
            fs.indexFolder(root),
            fs.folderConventions(root).catch(() => null),
            fs.documentLinkRoot(abs(target), root).catch(() => null),
          ]);
        const { linkPlanner } = await linkRewrite.load();
        const planner = linkPlanner(
          files.map((f) => f.path),
          {
            root: notesRoot(conventions) ?? root,
            from: abs(source),
            to: abs(target),
            linkRoot,
          },
        );
        for (const doc of documents) {
          if (!planner(doc)) continue;
          // Planned again on the text as it is now: it may have changed.
          await change(
            doc.path,
            (text) => planner({ path: doc.path, text })?.text ?? text,
          );
        }
      },
    ),
    "files.trash": withParams({ path: "string" }, async ({ path: target }) => {
      const root = write();
      await pluginsIpc.fsTrash(p.id, root, target);
      const full = absoluteIn(root, target);
      sendAppEvent(FILE_WRITTEN_EVENT, full);
      // Its tabs let go, as for a file trashed in the sidebar.
      sendAppEvent(ENTRY_TRASHED_EVENT, full);
      emitPluginEvent("fileDelete", { path: target });
    }),
    "files.createFolder": withParams({ path: "string" }, ({ path }) =>
      pluginsIpc.fsMkdir(p.id, write(), path),
    ),
    "files.frontmatterGet": withParams(
      { path: "string" },
      async ({ path: target }) => {
        const doc = openDocument(p.root(), target);
        const text = doc
          ? doc.text()
          : new TextDecoder().decode(
              await pluginsIpc.fsRead(p.id, p.root(), target),
            );
        const { readFrontmatterFull } =
          await import("../../utils/frontmatter-yaml");
        return readFrontmatterFull(text);
      },
    ),
    "files.frontmatterSet": withParams(
      { path: "string", frontmatter: "unknown" },
      async ({ path, frontmatter }) => {
        write();
        if (!isRecord(frontmatter))
          throw new Error("frontmatter is an object.");
        const { writeFrontmatterFull } =
          await import("../../utils/frontmatter-yaml");
        return change(path, (text) =>
          writeFrontmatterFull(text, frontmatter as Frontmatter),
        );
      },
    ),
    // A task's box set to one character, on the line the index gave.
    "files.setTask": withParams(
      { path: "string", line: "number?", status: "string" },
      async ({ path, line, status: mark }) => {
        write();
        if ([...mark].length !== 1 || mark === "]" || /[\r\n]/.test(mark))
          throw new Error("status is one character.");
        const at = line ?? -1;
        return change(path, (text) => {
          const lines = text.split("\n");
          const task = TASK_BOX.exec(lines[at] ?? "");
          if (!task) throw new Error(`No task on line ${at}.`);
          lines[at] = task[1] + mark + task[2];
          return lines.join("\n");
        });
      },
    ),
    "files.willSave": withParams({ on: "boolean?" }, ({ on }) => {
      setWillSave(p.id, on === true, (request, options) =>
        p.request<string | null>("$willSave", request, options),
      );
    }),
    // Loaded only when a plugin asks: the fonts are about 300 KB.
    "export.mathCss": () =>
      import("../../editor/math/katex-inline-css").then((m) =>
        m.katexInlineCss(),
      ),
    "export.willExport": withParams({ on: "boolean?" }, ({ on }) => {
      setWillExport(p.id, on === true, (page, options) =>
        p.request("$willExport", page, options),
      );
    }),
    "net.fetch": withParams(
      {
        url: "string",
        method: "string?",
        headers: "unknown",
        body: "bytes?",
        cancelId: "string?",
      },
      async ({ url, method, headers, body, cancelId }) => {
        const response = await pluginsIpc.http(p.id, {
          url,
          method,
          headers: (headers ?? undefined) as Record<string, string> | undefined,
          body: body ? toBase64(body) : undefined,
          bodyBase64: !!body,
          cancelId,
        });
        return { ...response, body: fromBase64(response.body) };
      },
    ),
    // A fetch whose signal aborted: it stops where it is.
    "net.cancel": withParams({ cancelId: "string" }, ({ cancelId }) =>
      pluginsIpc.httpCancel(p.id, cancelId),
    ),
    // Its own places: the project's is the open folder's, which Rust checks
    // project.data for.
    "store.get": withParams(
      { scope: "unknown", key: "string" },
      ({ scope, key }) =>
        pluginsIpc.storeGet(p.id, scope as StoreScope, place(scope), key),
    ),
    "store.set": withParams(
      { scope: "unknown", key: "string", value: "unknown" },
      ({ scope, key, value }) =>
        pluginsIpc.storeSet(
          p.id,
          scope as StoreScope,
          place(scope),
          key,
          value,
        ),
    ),
    "store.keys": withParams({ scope: "unknown" }, ({ scope }) =>
      pluginsIpc.storeKeys(p.id, scope as StoreScope, place(scope)),
    ),
    "store.read": withParams(
      { scope: "unknown", path: "string" },
      ({ scope, path }) =>
        pluginsIpc.storeRead(p.id, scope as StoreScope, place(scope), path),
    ),
    "store.write": withParams(
      { scope: "unknown", path: "string", text: "string" },
      ({ scope, path, text }) =>
        pluginsIpc.storeWrite(
          p.id,
          scope as StoreScope,
          place(scope),
          path,
          text,
        ),
    ),
    "store.files": withParams({ scope: "unknown" }, ({ scope }) =>
      pluginsIpc.storeFiles(p.id, scope as StoreScope, place(scope)),
    ),
    "store.delete": withParams(
      { scope: "unknown", path: "string" },
      ({ scope, path }) =>
        pluginsIpc.storeDelete(p.id, scope as StoreScope, place(scope), path),
    ),
    "secrets.get": withParams({ key: "string" }, ({ key }) =>
      pluginsIpc.secretGet(p.id, key),
    ),
    "secrets.set": withParams(
      { key: "string", value: "string?" },
      ({ key, value }) => pluginsIpc.secretSet(p.id, key, value ?? null),
    ),
    "clipboard.readText": () => {
      return navigator.clipboard.readText();
    },
    "clipboard.writeText": withParams({ text: "string" }, ({ text }) =>
      navigator.clipboard.writeText(text),
    ),
  };
}

/** `path` in the folder `root`, `/`-separated. */
function relOf(root: string, path: string): string {
  if (isFarUrl(root)) return farRelative(root, path);
  const r = slashed(root).replace(/\/$/, "");
  const full = slashed(path);
  return full.startsWith(`${r}/`) ? full.slice(r.length + 1) : basename(full);
}

/** The tab open on `path` (as given or under `root`), when it is one a
 *  plugin may reach as it may the file: in the open folder, and in nothing
 *  hidden there but the folder's own .textus - the backend's rule
 *  (access.rs in_folder). Else null, and the call goes to the backend,
 *  which says no where it should. */
export function openDocument(root: string, path: string) {
  const full = absoluteIn(root, path);
  return inOpenFolder(root, full)
    ? (getWindowAccess()?.documentAt(full) ?? null)
    : null;
}

/** `path` as a full path, as given or under `root`; refused when it isn't
 *  in the open folder. */
function within(root: string, path: string | undefined): string {
  if (!path) return root;
  const full = absoluteIn(root, path);
  if (!isWithin(full, root))
    throw new Error(`${path} isn't in the open folder.`);
  return full;
}
