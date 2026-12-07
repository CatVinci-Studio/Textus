import { backend } from "./backend";
import { isFarUrl } from "./far-files";

/** Backend commands for where a document's links lead; part of `fs`. */
export const linkCommands = {
  /** The file an Obsidian image embed names in the document's vault, or
   *  null; `folder` is the one open in the window. */
  resolveVaultImage: (docPath: string, link: string, folder: string | null) =>
    backend.files.resolve_vault_image(docPath, link, folder),
  /** Where a link's note part leads in the document's vault (a wikilink's
   *  name, or a Markdown link's path): the file, or where following it
   *  creates it; null outside the vault. */
  resolveNoteLink: (
    docPath: string,
    link: string,
    folder: string | null,
    wiki: boolean,
  ) => backend.files.resolve_note_link(docPath, link, folder, wiki),
  /** `resolveNoteLink` for each of `links`, in one call. */
  resolveNoteLinks: (
    docPath: string,
    links: string[],
    folder: string | null,
    wiki: boolean,
  ) => backend.files.resolve_note_links(docPath, links, folder, wiki),
  /** Where each of `asked` leads among `files` (absolute paths under
   *  `root`): the file, or where following it makes it; null above the
   *  root. Rust side: `resolve_links_among` (commands/vault/among.rs), the
   *  one resolver of links. */
  resolveLinksAmong: (
    root: string,
    files: readonly string[],
    asked: { note: string; wiki: boolean; from: string }[],
  ) => backend.files.resolve_links_among(root, [...files], asked),
  /** The folder a link from `/` is read from (typora-root-url, the git
   *  repository, the vault, the open folder); null for the disk's root. */
  documentLinkRoot: (docPath: string, folder: string | null) =>
    isFarUrl(docPath)
      ? Promise.resolve(null)
      : backend.files.document_link_root(docPath, folder),
};
