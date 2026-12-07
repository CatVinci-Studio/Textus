import { windowTabs, tabInUse } from "../../ui/layout/store";
import type { DocTab } from "../../editor/document/doc-tabs";
import { tabReadOnly } from "../../editor/document/read-only";
import { imageMimeForPath } from "../../editor/images/pasted-files";
import { dirname, isNoteFile } from "../../platform/utils/path";
import {
  INSERT_MARKDOWN_EVENT,
  sendAppEvent,
} from "../../platform/utils/events";
import { linkStyleAt } from "./link-style";
import {
  linkFiles,
  linkToTarget,
  type LinkFiles,
  type LinkStyle,
} from "./link-write";
import { linksAmong } from "./link-targets";

/** A Markdown picture's alt text, up to its "](". */
const ALT = /^!\[(?:\\.|[^\]\\])*\]/;

/** The link to `path` written in the document `from`: a picture for an
 *  image (`![](…)` with no alt, as a pasted picture is written, or
 *  `![[name]]`), else a link, in the folder's style. */
export async function fileLinkSource(
  files: LinkFiles,
  path: string,
  from: string,
  style: LinkStyle,
): Promise<string> {
  if (imageMimeForPath(path) === null)
    return linkToTarget(files, path, from, style);
  const embed = await linkToTarget(files, path, from, style, { embed: true });
  return style.wiki ? embed : embed.replace(ALT, "![]");
}

/** The two files a link from `from` to `path` is written among, in the
 *  folder `root` links resolve in. */
export function linkBetween(root: string, path: string, from: string) {
  return linkFiles(root, [path, from], linksAmong(root, [path, from]));
}

/** The document a link to a file goes into: the tab in use, saved, a note,
 *  and open to writing; null when there is none. */
export function documentToLinkFrom(
  tabs: readonly DocTab[],
  inUse: string,
): string | null {
  const tab = tabs.find((t) => t.id === inUse);
  if (!tab?.path || tab.view || !isNoteFile(tab.path) || tabReadOnly(tab))
    return null;
  return tab.path;
}

/** `documentToLinkFrom` for the window's tabs. */
export const linkingDocument = (): string | null =>
  documentToLinkFrom(windowTabs<DocTab>(), tabInUse());

/** A link to `path` put in at the caret of the document `from`, written
 *  as links there are (standard with %20, or wiki in a vault that uses
 *  them); `root` is the folder links resolve in. */
export async function linkToFile(
  path: string,
  from: string,
  root: string | null,
): Promise<void> {
  const style = await linkStyleAt(from);
  const files = linkBetween(root ?? dirname(from), path, from);
  sendAppEvent(
    INSERT_MARKDOWN_EVENT,
    await fileLinkSource(files, path, from, style),
  );
}
