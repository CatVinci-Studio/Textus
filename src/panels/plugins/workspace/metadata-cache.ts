import { slashed } from "../../../platform/utils/path";
import { headingIndex } from "../../../editor/markdown/link-target";
import {
  plugins as pluginsIpc,
  type PluginDocumentMeta,
} from "../../../platform/ipc";
import { onDiskChanged } from "../../../platform/disk-changes";
import {
  emitPluginEvent,
  getWindowAccess,
  onPluginEvent,
  type PluginLocation,
} from "../app-bridge";
import {
  parseYaml,
  type Frontmatter,
  type FrontmatterValue,
} from "../../../platform/utils/frontmatter";
import {
  existingTarget,
  linksAmong,
  type LinksAmong,
  type NoteTarget,
} from "../../../editor/links/link-targets";
import { PLUGIN_ASK_REST_MS } from "../../../platform/utils/timing";

/**
 * textus.metadata on the window's side: Rust's index of the open folder plus
 * what is worked out across documents (links, backlinks, tags, tasks).
 */

interface MetaTask {
  text: string;
  done: boolean;
  due: string | null;
  tags: string[];
  path: string;
  line: number;
  location: PluginLocation;
}

interface MetaDocument {
  path: string;
  rel: string;
  title: string;
  frontmatter: Frontmatter;
  headings: { level: number; text: string; line: number }[];
  links: {
    target: string;
    resolved: string | null;
    line: number;
    text: string;
    /** A `[[wiki link]]` (or `![[embed]]`), not a Markdown link. */
    wiki: boolean;
  }[];
  tags: string[];
  tasks: MetaTask[];
  /** Obsidian block ids, with their block's first words. */
  blockIds: { id: string; line: number; text: string }[];
  /** Front matter `aliases` / `alias`. */
  aliases: string[];
  blocks?: { id: string; kind: string; line: number }[];
  modifiedMs: number | null;
}

interface FolderIndex {
  root: string;
  documents: MetaDocument[];
  byPath: Map<string, MetaDocument>;
  /** The documents' paths, and where links lead among them (asked of the
   *  backend's resolver). */
  files: string[];
  links: LinksAmong;
  /** What the backend had read when this was made: the next ask gets
   *  only what changed after it. */
  generation: number;
  /** Each document as the backend sent it, by path. */
  sent: Map<string, PluginDocumentMeta>;
}

/** The existing file a link leads to. `wiki`: `link` is a wiki link's
 *  inside, without its brackets. */
function resolveIn(
  links: LinksAmong,
  link: string,
  from: string,
  wiki: boolean,
): Promise<string | null> {
  return existingTarget(links, wiki ? `[[${link}]]` : link, from);
}

export async function documentOf(
  meta: PluginDocumentMeta,
  links: LinksAmong,
): Promise<MetaDocument> {
  let frontmatter: Frontmatter = {};
  if (meta.frontmatter)
    try {
      frontmatter = parseYaml(meta.frontmatter);
    } catch {
      /* front matter we can't read is none */
    }
  return {
    path: meta.path,
    rel: meta.rel,
    title: meta.title,
    frontmatter,
    headings: meta.headings,
    links: await Promise.all(
      meta.links.map(async (l) => ({
        target: l.target,
        text: l.text,
        line: l.line,
        wiki: l.wiki,
        resolved: await resolveIn(links, l.target, meta.path, l.wiki),
      })),
    ),
    tags: withFrontmatterTags(meta.tags, frontmatter),
    tasks: meta.tasks.map((t) => ({
      ...t,
      path: meta.path,
      location: { path: meta.path, line: t.line, text: t.text.slice(0, 60) },
    })),
    blockIds: meta.blockIds,
    aliases: listOf(frontmatter.aliases ?? frontmatter.alias),
    blocks: meta.blocks ?? undefined,
    modifiedMs: meta.modifiedMs,
  };
}

/** A front matter list, or one value split at `split`, as strings:
 *  `tags: [a, b]`, `tags: a, b` and a YAML list all read the same. */
function listOf(value: FrontmatterValue | undefined, split = /,/): string[] {
  const items = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(split)
      : [];
  return items.flatMap((item) =>
    typeof item === "string" || typeof item === "number"
      ? [String(item).trim()].filter(Boolean)
      : [],
  );
}

/** The body's tags, and the front matter's (`tags:`, as Obsidian reads
 *  them, without "#"), each once. */
function withFrontmatterTags(tags: string[], frontmatter: Frontmatter) {
  const seen = new Set(tags.map((t) => t.toLowerCase()));
  const extra = listOf(frontmatter.tags ?? frontmatter.tag, /[,\s]+/)
    .map((t) => t.replace(/^#/, ""))
    .filter(
      (t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()),
    );
  return [...extra, ...tags];
}

let current: FolderIndex | null = null;
let pending: Promise<FolderIndex> | null = null;

/** The folder's index, brought up to date; `asker` is the plugin asking
 *  (Rust checks its files.read). Told to the plugins listening when
 *  anything changed since the last time. */
export async function refreshMetadataIndex(
  asker: string,
  root: string,
): Promise<FolderIndex> {
  if (pending) return pending;
  pending = (async () => {
    const was = current?.root === root ? current : null;
    const got = await pluginsIpc.metadataAll(
      asker,
      root,
      was?.generation ?? null,
    );
    current = await updated(root, was, got);
    const changed = got.whole
      ? was
        ? [...current.sent.keys()]
        : []
      : [...got.documents.map((d) => d.path), ...got.gone];
    if (changed.length) emitPluginEvent("metadata", { paths: changed });
    return current;
  })().finally(() => {
    pending = null;
  });
  return pending;
}

/** `was` with what the backend sent: only the changed documents read
 *  again while no document came or went (their links resolve as before);
 *  nothing new, `was` itself. */
async function updated(
  root: string,
  was: FolderIndex | null,
  got: Awaited<ReturnType<typeof pluginsIpc.metadataAll>>,
): Promise<FolderIndex> {
  if (was && !got.whole && !got.documents.length && !got.gone.length)
    return { ...was, generation: got.generation };
  const sent = new Map(got.whole || !was ? [] : was.sent);
  for (const path of got.whole ? [] : got.gone) sent.delete(path);
  const fresh = new Set<string>();
  for (const d of got.documents) {
    fresh.add(d.path);
    sent.set(d.path, d);
  }
  const same =
    !!was &&
    !got.whole &&
    !got.gone.length &&
    got.documents.every((d) => was.sent.has(d.path));
  const metas = [...sent.values()].sort((a, b) =>
    a.rel.toLowerCase() < b.rel.toLowerCase() ? -1 : 1,
  );
  const files = same ? was.files : metas.map((d) => d.path);
  const links = same ? was.links : linksAmong(root, files);
  // Every link of every document asked at once: one call to the resolver.
  const documents = await Promise.all(
    metas.map((m) =>
      same && !fresh.has(m.path)
        ? was.byPath.get(slashed(m.path))!
        : documentOf(m, links),
    ),
  );
  return {
    root,
    documents,
    byPath: new Map(documents.map((d) => [slashed(d.path), d])),
    files,
    links,
    generation: got.generation,
    sent,
  };
}

/** The line of a resolved link's heading or block in its note, as the
 *  index knows it; null for its top or one not found. */
export function targetLine(
  index: Pick<FolderIndex, "byPath">,
  target: NoteTarget,
): number | null {
  const doc = index.byPath.get(slashed(target.path));
  if (!doc) return null;
  if (target.block)
    return doc.blockIds.find((b) => b.id === target.block)?.line ?? null;
  if (!target.heading) return null;
  const at = headingIndex(
    doc.headings.map((h) => h.text),
    target.heading,
  );
  return at < 0 ? null : doc.headings[at].line;
}

export function backlinksIn(index: FolderIndex, path: string) {
  const target = slashed(path);
  return index.documents.flatMap((d) =>
    d.links
      .filter((l) => l.resolved && slashed(l.resolved) === target)
      .map((l) => ({ path: d.path, line: l.line, text: l.text })),
  );
}

export function tagsIn(index: FolderIndex): { tag: string; count: number }[] {
  const counts = new Map<string, { tag: string; count: number }>();
  for (const d of index.documents)
    for (const tag of d.tags) {
      const key = tag.toLowerCase();
      const entry = counts.get(key) ?? { tag, count: 0 };
      entry.count++;
      counts.set(key, entry);
    }
  return [...counts.values()].sort(
    (a, b) => b.count - a.count || a.tag.localeCompare(b.tag),
  );
}

export function tasksIn(
  index: FolderIndex,
  filter: { done?: boolean; path?: string; tag?: string },
): MetaTask[] {
  const tag = filter.tag?.replace(/^#/, "").toLowerCase();
  return index.documents.flatMap((d) =>
    filter.path && slashed(filter.path) !== slashed(d.path)
      ? []
      : d.tasks.filter(
          (t) =>
            (filter.done === undefined || t.done === filter.done) &&
            (!tag || t.tags.some((x) => x.toLowerCase() === tag)),
        ),
  );
}

// ---------------------------------------------------------------------------
// Keeping it up to date
// ---------------------------------------------------------------------------

/** The plugins listening for changes: kept for the window's folder as it
 *  is when something changes, so one opened or switched later counts too. */
const watchers = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let stopWatching: (() => void) | null = null;

function soon() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    const [asker] = watchers;
    const root = getWindowAccess()?.rootPath();
    if (asker && root) void refreshMetadataIndex(asker, root).catch(() => {});
  }, PLUGIN_ASK_REST_MS);
}

/** A plugin listens to metadata.onDidChange, a folder open or not yet. */
export function watchMetadata(plugin: string): void {
  watchers.add(plugin);
  if (stopWatching) return;
  const onWritten = () => soon();
  const stopChanges = onDiskChanged(onWritten);
  window.addEventListener("focus", onWritten);
  const stopSave = onPluginEvent("didSave", onWritten);
  stopWatching = () => {
    stopChanges();
    window.removeEventListener("focus", onWritten);
    stopSave();
  };
}

export function unwatchMetadata(plugin: string): void {
  watchers.delete(plugin);
  if (watchers.size || !stopWatching) return;
  stopWatching();
  stopWatching = null;
}
