import { grants } from "./grants";
import { isInside, slashed } from "../../platform/utils/path";
import { webviewsOf } from "./views/webviews";
import { shutInFolder } from "./store/hidden-files";

/** Whether plugin `id`, holding `granted`, may open `path`: a file its own
 *  view shows, or one of the open folder (`root`) with files.read - never
 *  one elsewhere on the disk. The one rule for every way a plugin opens. */
export function mayOpen(
  id: string,
  granted: readonly string[],
  root: string | null,
  path: string,
): boolean {
  if (webviewsOf(id).some((view) => view.resource === path)) return true;
  return (
    grants(granted, "files.read") &&
    !!root &&
    (path === root || inOpenFolder(root, path))
  );
}

/** Whether `path` is one of the open folder's own files a plugin may reach:
 *  under `root`, and not shut (hidden-rules.json, the backend's in_folder
 *  rule), for what the window hands out itself (an open tab, a file opened
 *  in a plugin's editor). */
export function inOpenFolder(root: string, path: string): boolean {
  if (!isInside(path, root)) return false;
  const rel = slashed(path).slice(slashed(root).replace(/\/$/, "").length + 1);
  return !shutInFolder(rel);
}
