import { plugins, type PluginFile } from "../../../platform/ipc";
import { replyFiles } from "./reply-files";
import { errorText } from "../../../platform/utils/error-text";
import { type PluginManifest } from "../../plugins/store/manifest-types";

/**
 * A plugin Textus AI wrote in a reply: each file in a fenced block whose info
 * string is the language and path (```js host.js). The manifest makes it one.
 */
export interface ReplyPlugin {
  /** The manifest, checked as an installed one is; null with `error`. */
  manifest: PluginManifest | null;
  error: string | null;
  files: PluginFile[];
}

const MANIFEST = "textus-plugin.json";

/** Reads a manifest's text as an installed one is (Rust's reading). */
type ReadManifest = (text: string) => Promise<unknown>;

/** The plugins `text` writes - one per manifest, with the named files
 *  after it up to the next manifest - each manifest read by `read`. */
export async function pluginsInReply(
  text: string,
  read: ReadManifest = plugins.readManifest,
): Promise<ReplyPlugin[]> {
  const found: ReplyPlugin[] = [];
  let current: PluginFile[] | null = null;
  for (const { path, text: body } of replyFiles(text)) {
    if (!path) continue;
    const file = { path, text: body };
    if (path === MANIFEST) {
      current = [file];
      found.push({ manifest: null, error: null, files: current });
    } else if (current) current.push(file);
  }
  await Promise.all(
    found.map(async (plugin) => {
      try {
        plugin.manifest = (await read(plugin.files[0].text)) as PluginManifest;
      } catch (err) {
        plugin.error = errorText(err);
      }
    }),
  );
  return found;
}
