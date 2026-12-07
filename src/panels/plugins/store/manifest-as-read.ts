import type { Contributes, PluginManifest } from "./manifest-types";

/**
 * A manifest as Rust's reading gives one (src-tauri/crates/plugins/src/manifest),
 * for where there is no Rust: the window's tests and the browser's stand-in
 * for the backend (src/shell/dev/tauri-shim.ts). It checks nothing - the rules and
 * their tests are Rust's - and gives a manifest Rust takes the shape Rust
 * gives it: what is left out filled as Rust fills it, and the spellings Rust
 * evens out (a key's case, an extension's dot) evened out. Its test holds
 * it to the backend's reading of manifest-read-cases.json.
 */
export function manifestAsRead(
  fields: Record<string, unknown> & { id: string },
): PluginManifest {
  const {
    main,
    engines,
    contributes = {},
    ...rest
  } = fields as Record<string, unknown> & {
    main?: string | string[];
    engines?: { textus?: string };
    contributes?: Record<string, unknown>;
  };
  const background =
    fields.background !== undefined ||
    (fields.permissions as string[] | undefined)?.includes("agents") ||
    (fields.requires as { setting: string }[] | undefined)?.some(
      (r) => r.setting === "runInBackground",
    );
  return {
    name: fields.id,
    version: "1.0.0",
    publisher: fields.id.split(".")[0],
    description: "",
    platforms: background ? ["desktop"] : ["desktop", "ios"],
    activationEvents: [],
    permissions: [],
    requires: [],
    needsTextusAi: false,
    l10n: {},
    ...rest,
    engine: engines?.textus ?? "*",
    ...(main === undefined
      ? {}
      : { main: typeof main === "string" ? [main] : main }),
    contributes: contributesAsRead(contributes),
    // cast: the fields this reads are normalised; the rest pass as written.
  } as unknown as PluginManifest;
}

type Entry = Record<string, unknown>;
const each = (value: unknown, read: (e: Entry) => Entry) =>
  ((value as Entry[] | undefined) ?? []).map(read);
const bare = (ext: unknown) => String(ext).replace(/^\./, "").toLowerCase();

/** `contributes` as Rust's reading leaves it. */
function contributesAsRead(c: Entry): Contributes {
  return {
    commands: [],
    menus: {},

    settings: [],
    settingsPage: null,
    embeds: [],
    hovers: [],
    links: [],
    statusItems: [],
    codeBlocks: [],
    agents: [],
    suggestFor: [],
    blockMenu: false,
    snippets: [],
    walkthroughs: [],
    ...c,
    sidebarTabs: each(c.sidebarTabs, (t) => ({ type: "webview", ...t })),
    views: each(c.views, (v) => ({ type: "webview", ...v })),
    aiTools: each(c.aiTools, (t) => ({
      parameters: { type: "object", properties: {} },
      ...t,
    })),
    keybindings: each(c.keybindings, (k) => ({
      ...k,
      key: String(k.key).toLowerCase(),
    })),
    customEditors: each(c.customEditors, (e) => ({
      frontMatter: [],
      priority: e.priority === "option" ? "option" : "default",
      ...e,
      filenamePatterns: each(e.filenamePatterns, (p) => p).map((p) =>
        String(p).toLowerCase(),
      ),
    })),
    completions: each(c.completions, (x) => ({ where: "any", ...x })),
    floatingViews: each(c.floatingViews, (v) => ({
      ...v,
      width: Math.round(Number(v.width ?? 160)),
      height: Math.round(Number(v.height ?? 160)),
      place: v.place ?? "either",
    })),
    documentTypes: each(c.documentTypes, (d) => ({
      extensions: each(d.extensions, (e) => e).map(bare),
      keep: d.keep
        ? { blockStarts: [], braces: false, jsx: false, ...(d.keep as Entry) }
        : null,
    })),
    textFiles: each(c.textFiles, (t) => ({
      extensions: each(t.extensions, (e) => e).map(bare),
      language: t.language ? String(t.language).toLowerCase() : null,
    })),
    folderDocuments: each(c.folderDocuments, (f) => ({
      ...f,
      extension: bare(f.extension),
    })),
    codeLanguages: each(c.codeLanguages, (l) => ({
      ...l,
      id: String(l.id).toLowerCase(),
      aliases: each(l.aliases, (a) => a).map((a) => String(a).toLowerCase()),
    })),
    fileIconThemes: each(c.fileIconThemes, (t) => ({
      ...t,
      path: String(t.path).replace(/^\.\//, ""),
    })),
    // cast: the fields this reads are normalised; the rest pass as written.
  } as unknown as Contributes;
}
