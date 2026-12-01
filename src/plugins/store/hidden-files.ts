import RULES from "./hidden-rules.json";

/** Hidden names never open to a plugin, wherever they are: keys, tokens,
 *  what runs, other plugins' storage. hidden-rules.json, which the backend
 *  reads too (plugins/access/paths.rs). */
const NEVER = new RegExp(RULES.never, "i");

/** Whether a plugin may ask for `hidden:<path>`: a file under a hidden
 *  folder or a hidden file of the open folder, named from its top, none
 *  of whose parts is a secret's. */
export function isHiddenFilePath(path: string): boolean {
  const parts = path.split("/");
  return (
    path.length <= 200 &&
    /^[A-Za-z0-9_. /-]+$/.test(path) &&
    parts[0].startsWith(".") &&
    parts.every((p) => p && p !== "." && p !== "..") &&
    !parts.some((p) => NEVER.test(p))
  );
}

/** Whether `rel` (from the open folder's top, with forward slashes) is
 *  shut to plugins: in something hidden, unless it is one of the folder's
 *  own hidden folders (.textus) or a shared setting another app keeps
 *  (Obsidian's). The backend's in_folder reads the same rules. */
export function shutInFolder(rel: string): boolean {
  if (RULES.openFiles.includes(rel)) return false;
  return rel
    .split("/")
    .some(
      (part, i) =>
        part.startsWith(".") && !(i === 0 && RULES.openFolders.includes(part)),
    );
}
