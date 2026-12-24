import { compareVersions } from "./versions";

/**
 * What changed in a plugin's versions, from the list its README keeps
 * (docs/dev/plugins/publishing.md): one item a version, newest first,
 * "- **0.3.2** - What changed.", or a run of them, "- **0.1.0-0.2.4** - …".
 */

const VERSION = String.raw`v?(\d+\.\d+\.\d+(?:-(?!\d+\.\d+\.\d+)[0-9A-Za-z.-]+)?)`;
const ITEM = new RegExp(
  String.raw`^[-*+]\s+(?:\*\*|__)?${VERSION}(?:\s*[-–]\s*${VERSION})?(?:\*\*|__)?(?=[\s:-]|$)`,
);
const FENCE = /^\s*(`{3,}|~{3,})/;

/** The items of `readme`'s list for versions after `installed`, up to
 *  `offered`, as Markdown; "" when it lists none of them. */
export function changesSince(
  readme: string,
  installed: string,
  offered: string,
): string {
  const kept: string[] = [];
  let taking = false;
  let fence: string | null = null;
  for (const line of readme.split(/\r?\n/)) {
    const mark = FENCE.exec(line)?.[1];
    const inFence = fence !== null;
    if (mark && fence === null) fence = mark;
    else if (mark && fence && mark.startsWith(fence)) fence = null;
    const item = inFence || mark ? null : ITEM.exec(line);
    if (item) {
      // A run of versions counts by its last.
      const version = item[2] ?? item[1]!;
      taking =
        compareVersions(version, installed) > 0 &&
        compareVersions(version, offered) <= 0;
    } else if (/^\S/.test(line)) taking = false;
    // An item's own further lines are indented under it.
    if (taking) kept.push(line);
  }
  return kept.join("\n").trim();
}
