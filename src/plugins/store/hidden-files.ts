import RULES from "./hidden-rules.json";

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
