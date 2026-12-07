import { pluginDocumentExtensions } from "../../editor/document/document-name";
import { MARKDOWN_EXTENSIONS } from "../../platform/bindings/files";
import type { NoteLink } from "../../platform/utils/note-link";
import { isNoteFile, realSlashed, slashed } from "../../platform/utils/path";

/**
 * The file names a link's note may be, in the order they are tried: a
 * Markdown note first (`[[Note v1.2]]` is `Note v1.2.md`, not a ".2" file),
 * then one of `documents` (the plugins' document types, lower case, no dot),
 * then the name as written (`[[file.pdf]]`). The stand-in's copy of
 * Rust's `file_names` (`commands/vault.rs`).
 */
function noteFileNames(
  note: string,
  documents: readonly string[] = [],
): string[] {
  const dot = note.lastIndexOf(".");
  const ext = dot < 0 ? "" : note.slice(dot + 1).toLowerCase();
  if (isNoteFile(note) || (ext && documents.includes(ext))) return [note];
  return [
    ...[...MARKDOWN_EXTENSIONS, ...documents].map((e) => `${note}.${e}`),
    note,
  ];
}

/** A folder's files by their path from its root ("a/Note.md"), looked up
 *  without case and by name. */
interface NoteIndex {
  /** Lower-cased path to the path as on disk. */
  byPath: Map<string, string>;
  /** Lower-cased file name to every path with it. */
  byName: Map<string, string[]>;
}

function noteIndex(paths: readonly string[]): NoteIndex {
  const byPath = new Map<string, string>();
  const byName = new Map<string, string[]>();
  for (const path of paths) {
    const lower = path.toLowerCase();
    byPath.set(lower, path);
    const name = lower.slice(lower.lastIndexOf("/") + 1);
    const same = byName.get(name);
    if (same) same.push(path);
    else byName.set(name, [path]);
  }
  return { byPath, byName };
}

/** The file names `note` may be: a plugin's document type is Markdown in
 *  another dress, so `[[Talk]]` finds `Talk.qmd` here as a click does. */
const spellings = (note: string) =>
  noteFileNames(note, pluginDocumentExtensions());

/** `link` from the folder `dir`, "." and ".." folded; null above the root. */
function joined(dir: string, link: string): string | null {
  const parts = dir ? dir.split("/") : [];
  for (const part of link.split(/[\\/]/)) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

// Not utils' dirname: a path from the root has "" for the top, where dirname
// gives back a bare name itself.
function folderOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

/** Steps between two folders: up to their common one, then down. */
function distance(from: string, to: string): number {
  const a = from ? from.split("/") : [];
  const b = to ? to.split("/") : [];
  let common = 0;
  while (common < a.length && common < b.length && a[common] === b[common])
    common++;
  return a.length - common + (b.length - common);
}

/** The file at `path` from the root in any of `note`'s spellings. */
function direct(index: NoteIndex, path: string | null): string | null {
  if (path === null) return null;
  for (const name of spellings(path)) {
    const found = index.byPath.get(name.toLowerCase());
    if (found) return found;
  }
  return null;
}

/** A name, or a path's tail, found anywhere: the nearest to `fromDir`,
 *  then the shortest path, then the first alphabetically. */
function byName(
  index: NoteIndex,
  note: string,
  fromDir: string,
): string | null {
  const names = spellings(note);
  // A note's spellings (.md, .markdown) compete as one; a name as written
  // is only tried after them.
  const groups =
    names.length > 1 ? [names.slice(0, -1), names.slice(-1)] : [names];
  for (const group of groups) {
    const found = group.flatMap((name) => {
      const lower = name.toLowerCase().replace(/^\.\//, "");
      const file = lower.slice(lower.lastIndexOf("/") + 1);
      const tail = `/${lower}`;
      return (index.byName.get(file) ?? []).filter((path) => {
        const p = path.toLowerCase();
        return p === lower || p.endsWith(tail);
      });
    });
    if (!found.length) continue;
    return found.sort(
      (a, b) =>
        distance(fromDir, folderOf(a)) - distance(fromDir, folderOf(b)) ||
        a.length - b.length ||
        (a < b ? -1 : a > b ? 1 : 0),
    )[0];
  }
  return null;
}

/** Where the parsed `link`, in the file `from` (both from the root), leads
 *  among the indexed files; null when nothing there is it. */
function pickNote(
  index: NoteIndex,
  link: NoteLink,
  from: string,
): string | null {
  const note = slashed(link.note);
  if (!note) return from;
  const fromDir = folderOf(from);
  if (note.startsWith("/")) return direct(index, joined("", note));
  const relative = note.startsWith("./") || note.startsWith("../");
  if (!link.wiki || relative) {
    const found = direct(index, joined(fromDir, note));
    // A bare Markdown link name is looked for elsewhere too, as a wikilink.
    if (found || relative || note.includes("/")) return found;
    return byName(index, note, fromDir);
  }
  if (note.includes("/"))
    return (
      direct(index, joined("", note)) ??
      direct(index, joined(fromDir, note)) ??
      byName(index, note, fromDir)
    );
  return byName(index, note, fromDir);
}

/** One link asked about, and where it leads: `resolve_links_among`'s
 *  shapes (src-tauri/crates/files/src/vault/among.rs). */
interface LinkAsked {
  note: string;
  wiki: boolean;
  from: string;
}
interface LinkTarget {
  path: string;
  exists: boolean;
}

/** `path` from the folder `root`, with "/"; as it is outside it. */
function relativeTo(root: string, path: string): string {
  const base = realSlashed(root).replace(/\/+$/, "");
  const full = realSlashed(path);
  return full.startsWith(`${base}/`) ? full.slice(base.length + 1) : full;
}

/**
 * `resolve_links_among` in the browser, where there is no backend: the
 * dev shim's and unit tests' stand-in for Rust's one resolver, held to its
 * rules by the case table Rust runs (link-stand-in.test.ts). The app never
 * imports it.
 */
export function standInResolveAmong(
  root: string,
  files: readonly string[],
  asked: readonly LinkAsked[],
): (LinkTarget | null)[] {
  const base = realSlashed(root).replace(/\/+$/, "");
  const index = noteIndex(files.map((f) => relativeTo(root, f)));
  return asked.map(({ note: written, wiki, from: fromPath }) => {
    const from = relativeTo(root, fromPath);
    const note = slashed(written.trim());
    const found = pickNote(
      index,
      { wiki, embed: false, note, headings: [], block: null, alias: null },
      from,
    );
    const at =
      found ??
      joined(
        note.startsWith("/") ||
          (wiki && note.includes("/") && !note.startsWith("."))
          ? ""
          : folderOf(from),
        spellings(note.replace(/^\//, ""))[0],
      );
    return at === null
      ? null
      : { path: `${base}/${at}`, exists: found !== null };
  });
}
