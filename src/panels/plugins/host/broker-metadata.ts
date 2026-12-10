import { plugins as pluginsIpc } from "../../../platform/ipc";
import {
  backlinksIn,
  documentOf,
  refreshMetadataIndex,
  targetLine,
  tagsIn,
  tasksIn,
} from "../workspace/metadata-cache";
import {
  linkFiles,
  linkToTarget,
  type LinkToOptions,
} from "../../../editor/links/link-write";
import { resolveWritten } from "../../../editor/links/link-targets";
import { linkStyleAt } from "../../../editor/links/link-style";
import { type PluginScope } from "./broker-scope";
import { withParams } from "./api-params";

/** metadata.linkTo's options: an empty text is none. */
const LINK_OPTIONS = {
  object: {
    heading: "string?",
    block: "string?",
    alias: "string?",
    embed: "boolean?",
    style: "unknown",
  },
} as const;

/**
 * A plugin's questions about the open folder's documents, answered from the
 * index. They need files.read, which `p.root()` checks.
 */
export function metadataHandlers(p: PluginScope) {
  const index = () => refreshMetadataIndex(p.id, p.root());
  return {
    "metadata.get": withParams({ path: "string" }, async ({ path }) => {
      const root = p.root();
      const meta = await pluginsIpc.metadataGet(p.id, root, path);
      if (!meta) return null;
      return documentOf(meta, (await index()).links);
    }),
    "metadata.all": async () => (await index()).documents,
    "metadata.backlinks": withParams({ path: "string" }, async ({ path }) =>
      backlinksIn(await index(), path),
    ),
    "metadata.resolveLink": withParams(
      { link: "string", from: "string" },
      async ({ link, from }) => {
        const target = await resolveWritten((await index()).links, link, from);
        return target?.exists ? target.path : null;
      },
    ),
    "metadata.resolveNote": withParams(
      { link: "string", from: "string" },
      async ({ link, from }) => {
        const folder = await index();
        const target = await resolveWritten(folder.links, link, from);
        return target && { ...target, line: targetLine(folder, target) };
      },
    ),
    "metadata.linkTo": withParams(
      { to: "string", from: "string", options: LINK_OPTIONS },
      async ({ to, from: source, options: o }) => {
        const [folder, style] = await Promise.all([
          index(),
          linkStyleAt(source),
        ]);
        const wanted: LinkToOptions = {
          heading: o?.heading || undefined,
          block: (o?.block || undefined)?.replace(/^\^/, ""),
          alias: o?.alias || undefined,
          embed: o?.embed === true,
        };
        return linkToTarget(
          linkFiles(folder.root, folder.files, folder.links),
          to,
          source,
          o?.style === "wiki" || o?.style === "markdown"
            ? { ...style, wiki: o.style === "wiki" }
            : style,
          wanted,
        );
      },
    ),
    "metadata.tags": async () => tagsIn(await index()),
    "metadata.tasks": withParams(
      { done: "boolean?", path: "string?", tag: "string?" },
      async ({ done, path, tag }) =>
        tasksIn(await index(), { done, path, tag }),
    ),
    "metadata.search": withParams(
      { query: "string", limit: "number?" },
      async ({ query, limit }) => {
        const found = await pluginsIpc.fsSearch(
          p.id,
          p.root(),
          query,
          limit ?? null,
        );
        return {
          truncated: found.truncated,
          hits: found.hits.map((h) => ({
            path: h.path,
            rel: h.rel,
            line: h.line,
            text: h.text,
            // From 1.7: where it opens, its line from 0 as every Location's.
            location: { path: h.path, line: h.line - 1 },
          })),
        };
      },
    ),
  };
}
