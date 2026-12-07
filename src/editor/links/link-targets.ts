import type { LinkTarget } from "../../platform/bindings/files";
import { fs } from "../../platform/ipc";
import { parseNoteLink } from "../../platform/utils/note-link";
import { isNoteFile } from "../../platform/utils/path";

/**
 * Where links lead among a list of files, asked of the backend's one
 * resolver (`resolve_links_among`, the rules a click follows): every link
 * asked in the same tick goes in one call, so a rename's or an index's
 * thousands of links are a few round trips, not one each. The window has
 * no resolver of its own.
 */

/** One link's note part as written, whether it is a `[[wiki link]]`, and
 *  the file it is in (absolute). */
interface LinkAsked {
  note: string;
  wiki: boolean;
  from: string;
}

export type LinksAmong = (asked: LinkAsked) => Promise<LinkTarget | null>;

/** A resolver among `files` (absolute paths under `root`). */
export function linksAmong(root: string, files: readonly string[]): LinksAmong {
  let queued: {
    asked: LinkAsked;
    answer: (t: LinkTarget | null) => void;
    fail: (e: unknown) => void;
  }[] = [];
  const send = () => {
    const batch = queued;
    queued = [];
    Promise.resolve()
      .then(() =>
        fs.resolveLinksAmong(
          root,
          files,
          batch.map((q) => q.asked),
        ),
      )
      .then(
        (targets) => batch.forEach((q, i) => q.answer(targets[i] ?? null)),
        (error: unknown) => batch.forEach((q) => q.fail(error)),
      );
  };
  return (asked) =>
    new Promise((answer, fail) => {
      if (!queued.length) queueMicrotask(send);
      queued.push({ asked, answer, fail });
    });
}

/** What a resolved link says about its target (contract B's ResolvedLink,
 *  less `line`, which needs the target's headings). */
export interface NoteTarget {
  path: string;
  exists: boolean;
  kind: "note" | "file";
  heading?: string;
  block?: string;
  alias?: string;
}

/** `link` as written (`[[Note#H|alias]]`, a Markdown link's target) from
 *  the file `from`, with what it says beside its file. */
export async function resolveWritten(
  among: LinksAmong,
  link: string,
  from: string,
): Promise<NoteTarget | null> {
  const parsed = parseNoteLink(link);
  if (!parsed) return null;
  const target = await among({ note: parsed.note, wiki: parsed.wiki, from });
  if (!target) return null;
  const heading = parsed.headings.at(-1);
  return {
    path: target.path,
    exists: target.exists,
    kind: isNoteFile(target.path) ? "note" : "file",
    ...(heading ? { heading } : {}),
    ...(parsed.block ? { block: parsed.block } : {}),
    ...(parsed.alias ? { alias: parsed.alias } : {}),
  };
}

/** The existing file `link` (as written) leads to from `from`. */
export async function existingTarget(
  among: LinksAmong,
  link: string,
  from: string,
): Promise<string | null> {
  const target = await resolveWritten(among, link, from);
  return target?.exists ? target.path : null;
}
