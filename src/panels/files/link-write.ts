import { noteLinkSource } from "../../editor/markdown/link-syntax";
import { noteStem, realSlashed, relativePath } from "../../platform/utils/path";
import type { LinksAmong } from "./link-targets";

/**
 * How Textus writes a link to a file: in the folder's style, by its name
 * alone when the name leads back to it (asked of the backend's resolver,
 * `link-targets.ts`), else by its path.
 */

/** How a folder writes new links: an Obsidian vault's "Use [[Wikilinks]]"
 *  and "New link format"; outside one, `[[wiki]]` by the shortest name. */
export interface LinkStyle {
  wiki: boolean;
  format: "shortest" | "relative" | "absolute";
}

/** Where nothing says otherwise: a standard link by its path from the
 *  note, which opens in any app - [Nov 8](Week45/Nov%208.md). */
export const DEFAULT_LINK_STYLE: LinkStyle = {
  wiki: false,
  format: "relative",
};

export interface LinkToOptions {
  heading?: string;
  block?: string;
  alias?: string;
  embed?: boolean;
}

/** `path` from the folder `root`, with "/"; as it is outside it. */
export function relativeTo(root: string, path: string): string {
  const base = realSlashed(root).replace(/\/+$/, "");
  const full = realSlashed(path);
  return full.startsWith(`${base}/`) ? full.slice(base.length + 1) : full;
}

// Not utils' dirname: a path from the root has "" for the top.
function folderOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

/** The folder links written in the document `doc` start from, as a path
 *  from `root`. */
export function linkFolderIn(root: string, doc: string): string {
  return folderOf(relativeTo(root, doc));
}

/** The files a link may be written among: `root` and every file under it,
 *  and how many have each name (lower case). */
export interface LinkFiles {
  root: string;
  names: Map<string, number>;
  among: LinksAmong;
}

/** `files` (absolute, under `root`) to write links among, asking `among`. */
export function linkFiles(
  root: string,
  files: readonly string[],
  among: LinksAmong,
): LinkFiles {
  const names = new Map<string, number>();
  for (const file of files) {
    const s = realSlashed(file);
    const name = s.slice(s.lastIndexOf("/") + 1).toLowerCase();
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  return { root, names, among };
}

/** How a link from `from` names `to` (both absolute): the name alone
 *  when it finds `to` and no other file has it, else the path. Rust's
 *  `wiki_embed` (conventions) writes a pasted picture's `![[name]]` by the
 *  same rule. */
async function namedAs(
  files: LinkFiles,
  to: string,
  from: string,
  style: LinkStyle,
): Promise<string> {
  const rel = relativeTo(files.root, to);
  const fromRel = relativeTo(files.root, from);
  const shown = (path: string) => (style.wiki ? noteStem(path) : path);
  if (style.format === "relative")
    return shown(relativePath(folderOf(fromRel), rel));
  const file = rel.slice(rel.lastIndexOf("/") + 1);
  if (
    style.format === "shortest" &&
    (files.names.get(file.toLowerCase()) ?? 0) <= 1
  ) {
    const name = shown(file);
    const found = await files.among({ note: name, wiki: style.wiki, from });
    if (
      found?.exists &&
      realSlashed(found.path).toLowerCase() === realSlashed(to).toLowerCase()
    )
      return name;
  }
  return shown(rel);
}

/** The link Textus writes from `from` to `to` (both absolute):
 *  `[[#Heading]]` within the same note. */
export async function linkToTarget(
  files: LinkFiles,
  to: string,
  from: string,
  style: LinkStyle,
  options: LinkToOptions = {},
): Promise<string> {
  const self =
    !!(options.heading || options.block) &&
    realSlashed(to).toLowerCase() === realSlashed(from).toLowerCase();
  const target = self ? "" : await namedAs(files, to, from, style);
  // A [[link]] that needs its path shows the note's name, not the path.
  const alias =
    options.alias ??
    (style.wiki && target.includes("/")
      ? target.slice(target.lastIndexOf("/") + 1)
      : undefined);
  return noteLinkSource({ ...options, alias, wiki: style.wiki, target });
}
