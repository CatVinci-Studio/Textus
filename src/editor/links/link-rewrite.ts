import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";
import {
  decodeUrlPath,
  isNoteFile,
  linkPath,
  noteStem,
  relativePath,
  realSlashed,
  slashed,
} from "../../platform/utils/path";
import { existingTarget, linksAmong, type LinksAmong } from "./link-targets";

/**
 * Links to renamed or moved files, made to point at their new place. A link
 * changes only when it led to a file that moved, as a click reads it
 * (the backend's one resolver, `link-targets.ts`) - never because another note shares
 * its name - and only its target's characters change; every other byte
 * stays.
 */

/** A rename or move: the files there were, and where each went. */
interface LinkMove {
  /** The folder whose files are known; a wiki link's path starts here. */
  root: string;
  /** Every file under `root` before the move, absolute. */
  files: string[];
  /** Where a file went; null for one that stayed. */
  moved: (path: string) => string | null;
  /** Where a link from "/" starts (`document_link_root`); null for the
   *  disk's root. `root` when not given. */
  linkRoot?: string | null;
}

// Not utils' dirname, which reads a content:// URL by its document id and
// gives a bare name back as is; here a folder is all before the last "/".
function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i > 0 ? path.slice(0, i) : "/";
}

// Not basename, which also splits at "\" and reads file:// and content://
// URLs: on macOS and Linux a file's "\" is part of its name.
function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

const isRelative = (link: string) => /^\.\.?\//.test(link);

/** `link` from the folder `dir`, `.` and `..` folded (utils' joinPath keeps
 *  them). */
function join(dir: string, link: string): string {
  const parts = realSlashed(dir).split("/");
  for (const part of slashed(link).split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/") || "/";
}

const decode = decodeUrlPath;

function codeRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  const visit = (node: Nodes) => {
    if (node.type === "code" || node.type === "inlineCode") {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start !== undefined && end !== undefined) ranges.push([start, end]);
    } else if ("children" in node) node.children.forEach(visit);
  };
  visit(fromMarkdown(text));
  return ranges;
}

/** The folder's files before and after the move, indexed once for every
 *  document a move touches. */
interface Context {
  root: string;
  linkRoot: string | null;
  before: LinksAmong;
  after: LinksAmong;
  moved: (path: string) => string | null;
}

function contextOf(move: LinkMove): Context {
  const moved = (path: string) => {
    const to = move.moved(path);
    return to === null ? null : realSlashed(to);
  };
  const files = move.files.map(realSlashed);
  const root = realSlashed(move.root).replace(/\/+$/, "") || "/";
  const linkRoot = move.linkRoot === undefined ? root : move.linkRoot;
  return {
    root,
    linkRoot:
      linkRoot === null ? null : realSlashed(linkRoot).replace(/\/+$/, ""),
    before: linksAmong(root, files),
    after: linksAmong(
      root,
      files.map((f) => moved(f) ?? f),
    ),
    moved,
  };
}

/** The existing file `link` (as written) leads to from `doc`, as a click
 *  takes it. */
const existing = (among: LinksAmong, link: string, doc: string) =>
  existingTarget(among, link, doc).then((p) => p && realSlashed(p));

/** How a link names its file, so the new link is written the same way. */
type Form = "relative" | "name" | "path";

/** One link's target in the text, and what replaces it. */
interface Edit {
  start: number;
  end: number;
  text: string;
}

// [label](target "title"), ![alt](target), and a reference definition
// `[id]: target` (not a footnote's); the target is group 2 or 4.
const MARKDOWN_LINK =
  /(!?\[[^\]\n]*\]\()(<[^>\n]+>|[^)\s]+)(?=(?:\s+"[^"\n]*")?\))|(^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*)(<[^>\n]+>|\S+)/gm;
// [[name#heading|label]] and ![[…]]; a `\|` in a table ends the name too.
const WIKI_LINK = /\[\[([^\]|#\n]*)(?=[#|\]])/g;

async function rewriteWith(
  text: string,
  doc: string,
  ctx: Context,
): Promise<{ text: string; count: number }> {
  const { before, after, moved, root } = ctx;
  const oldDoc = realSlashed(doc);
  const newDoc = moved(oldDoc) ?? oldDoc;
  const docMoved = newDoc !== oldDoc;
  const oldDir = dirOf(oldDoc);
  const newDir = dirOf(newDoc);
  const edits: Edit[] = [];
  const edit = (start: number, written: string, next: string | null) => {
    if (next !== null && next !== written)
      edits.push({ start, end: start + written.length, text: next });
  };
  // `.md` stays only where it was written: "[[Note v1.2]]" has none. The
  // name as written splits at "\" too, as the resolver reads it.
  const spelling = (target: string, found: string, written: string) =>
    nameOf(found).toLowerCase() === nameOf(slashed(written)).toLowerCase() ||
    !isNoteFile(target)
      ? (path: string) => path
      : noteStem;

  /** A Markdown link's new path, or null to leave it. */
  const markdownTarget = async (
    file: string,
    decoded: string,
  ): Promise<string | null> => {
    if (decoded.startsWith("/") || /^[a-z]:\//i.test(decoded)) {
      const base = decoded.startsWith("/") ? ctx.linkRoot : null;
      const full = base === null ? decoded : `${base}${decoded}`;
      // Only a file of the folder is known; it is looked up as "/" from it.
      if (full !== root && !full.startsWith(`${root}/`)) return null;
      const found = await existing(
        before,
        `/${relativePath(root, full)}`,
        oldDoc,
      );
      const target = found && moved(found);
      if (!target) return null;
      return base === null ? target : `/${relativePath(base, target)}`;
    }
    const direct = isRelative(file) ? file : `./${file}`;
    let found = await existing(before, direct, oldDoc);
    let form: Form = "relative";
    if (!found) {
      found = await existing(before, file, oldDoc);
      form = "name";
    }
    // A link to nothing still leads to the same place from a moved document.
    if (!found && !docMoved) return null;
    found ??= join(oldDir, decoded);
    const target = moved(found) ?? found;
    if (!docMoved && target === found) return null;
    const leads = await existing(
      after,
      form === "relative" ? direct : file,
      newDoc,
    );
    if (leads === target) return null;
    const ext = spelling(target, found, decoded);
    if (form === "name") {
      const bare = ext(nameOf(target));
      if ((await existing(after, bare, newDoc)) === target) return bare;
    }
    const path = ext(relativePath(newDir, target));
    return file.startsWith("./") && !path.startsWith(".") ? `./${path}` : path;
  };

  /** A wiki link's new name, or null to leave it. */
  const wikiTarget = async (name: string): Promise<string | null> => {
    const found = await existing(before, `[[${name}]]`, oldDoc);
    if (!found) return null;
    const target = moved(found) ?? found;
    if (!docMoved && target === found) return null;
    if ((await existing(after, `[[${name}]]`, newDoc)) === target) return null;
    const ext = spelling(target, found, name);
    const form: Form = isRelative(name)
      ? "relative"
      : /[\\/]/.test(name)
        ? "path"
        : "name";
    if (form === "relative") {
      const path = ext(relativePath(newDir, target));
      return path.startsWith(".") ? path : `./${path}`;
    }
    const short = ext(nameOf(target));
    return form === "name" &&
      (await existing(after, `[[${short}]]`, newDoc)) === target
      ? short
      : ext(relativePath(root, target));
  };

  // Every link of the document asked at once: its questions go to the
  // resolver together, a few round trips for the whole document.
  const asked: Promise<void>[] = [];
  for (const m of text.matchAll(MARKDOWN_LINK)) {
    const written = m[2] ?? m[4];
    const start = (m.index ?? 0) + (m[1] ?? m[3]).length;
    const angle = written.startsWith("<");
    const bare = angle ? written.slice(1, -1) : written;
    const scheme =
      /^[a-z][a-z0-9+.-]*:/i.test(bare) && !/^[a-z]:[\\/]/i.test(bare);
    if (scheme || bare.startsWith("#")) continue;
    const hash = bare.indexOf("#");
    const file = hash < 0 ? bare : bare.slice(0, hash);
    const fragment = hash < 0 ? "" : bare.slice(hash);
    const decoded = slashed(decode(file));
    if (!decoded) continue;
    asked.push(
      markdownTarget(file, decoded).then((path) =>
        edit(
          start,
          written,
          path === null
            ? null
            : angle
              ? `<${path}${fragment}>`
              : linkPath(path) + fragment,
        ),
      ),
    );
  }

  for (const m of text.matchAll(WIKI_LINK)) {
    const raw = m[1];
    const name = raw.trim().replace(/\\$/, "");
    if (!name) continue; // [[#heading]] in the same note
    const start = (m.index ?? 0) + 2 + raw.indexOf(name);
    asked.push(wikiTarget(name).then((next) => edit(start, name, next)));
  }
  await Promise.all(asked);

  if (edits.length === 0) return { text, count: 0 };

  // From the end, each piece once, joined at the end: splicing each edit
  // into the whole text, and testing every code span per edit, was
  // O(edits x text). Code spans come in document order, never nested.
  const code = codeRanges(text);
  let span = code.length - 1;
  const inCode = (offset: number) => {
    while (span >= 0 && code[span][0] > offset) span--;
    return span >= 0 && offset < code[span][1];
  };
  const pieces: string[] = [];
  let count = 0;
  let last = text.length;
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    if (e.end > last || inCode(e.start)) continue;
    pieces.push(text.slice(e.end, last), e.text);
    last = e.start;
    count++;
  }
  pieces.push(text.slice(0, last));
  return { text: pieces.reverse().join(""), count };
}

/** Where `path` went when `from` became `to` (a file, or a folder and all in it). */
export function movedBy(from: string, to: string) {
  const a = realSlashed(from);
  const b = realSlashed(to);
  return (path: string): string | null => {
    const p = realSlashed(path);
    if (p === a) return b;
    return p.startsWith(`${a}/`) ? b + p.slice(a.length) : null;
  };
}

/** A document whose links a rename changed, and how many. */
interface LinkUpdate {
  path: string;
  text: string;
  count: number;
}

interface LinkPlan {
  root: string;
  from: string;
  to: string;
  linkRoot?: string | null;
}

/**
 * What `from` becoming `to` does to one document's links, worked out after
 * the move: `files` and the document's path are where they are now. Null
 * when none change. Built once, it is asked again for each document.
 */
export function linkPlanner(
  files: string[],
  plan: LinkPlan,
): (doc: { path: string; text: string }) => Promise<LinkUpdate | null> {
  const back = movedBy(plan.to, plan.from);
  const oldFiles = files.map((f) => back(f) ?? realSlashed(f));
  const from = realSlashed(plan.from);
  // A hidden or ignored file isn't indexed, but its links still count.
  if (!oldFiles.some((f) => f === from || f.startsWith(`${from}/`)))
    oldFiles.push(from);
  const ctx = contextOf({
    root: plan.root,
    files: oldFiles,
    moved: movedBy(plan.from, plan.to),
    linkRoot: plan.linkRoot,
  });
  return async (doc) => {
    const oldPath = back(doc.path) ?? realSlashed(doc.path);
    const { text, count } = await rewriteWith(doc.text, oldPath, ctx);
    return count > 0 ? { path: doc.path, text, count } : null;
  };
}
