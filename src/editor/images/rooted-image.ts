import { fs } from "../../platform/ipc";
import { onDiskChanged } from "../../platform/disk-changes";
import { windowFolder } from "../../platform/window-folder";
import { decodeUrlPath } from "../../platform/utils/path";

/** Each document's root, as read; read again once anything it rests on
 *  changed on disk (its front matter, a marker file above it). */
const roots = new Map<string, Promise<string | null>>();
let hearing = false;

/** Where `/` points for `doc`: its typora-root-url, its site's, vault's or
 *  repository's root, or the window's folder; null for the disk's root. */
function linkRoot(doc: string): Promise<string | null> {
  if (!hearing) {
    hearing = true;
    onDiskChanged(() => roots.clear());
  }
  const known = roots.get(doc);
  if (known) return known;
  const root = fs.documentLinkRoot(doc, windowFolder()).catch(() => null);
  roots.set(doc, root);
  return root;
}

/**
 * The file a `/`-started image src names in `doc`: under the document's
 * link root, as Typora and GitHub read it, unless only the disk path holds
 * the picture (`/Users/me/a.png`).
 */
export async function rootedImagePath(
  src: string,
  doc: string,
): Promise<string> {
  const path = decodeUrlPath(src);
  const root = await linkRoot(doc);
  if (!root) return path;
  const inRoot = `${root.replace(/[\\/]+$/, "")}${path}`;
  const there = async (at: string) =>
    (await fs.diskState(at)).kind === "present";
  if (await there(inRoot)) return inRoot;
  return (await there(path)) ? path : inRoot;
}
