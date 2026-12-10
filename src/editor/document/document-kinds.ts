import { createSubscribers } from "../../platform/utils/store";
import type { VerbatimRules } from "../markdown/verbatim-rules";

/**
 * The kinds of file the plugins that are on add to Textus's own: documents
 * by extension, folders opened as one document, text files with a
 * language. The plugins' store writes it whenever its plugins change
 * (plugin-records.ts); what names a file reads it here, below the plugins.
 */
export interface PluginKinds {
  documentTypes: readonly {
    extensions: readonly string[];
    keep: VerbatimRules | null;
  }[];
  folderDocuments: readonly {
    extension: string;
    documents: readonly string[];
  }[];
  textFiles: readonly {
    extensions: readonly string[];
    language: string | null;
  }[];
}

let kinds: PluginKinds = {
  documentTypes: [],
  folderDocuments: [],
  textFiles: [],
};
const subscribers = createSubscribers();

export const pluginKinds = (): PluginKinds => kinds;

export const subscribeKinds = subscribers.subscribe;

export function setPluginKinds(next: PluginKinds): void {
  kinds = next;
  subscribers.publish();
}
