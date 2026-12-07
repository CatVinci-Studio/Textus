import { lazyModule } from "../../platform/lazy/lazy-module";
import type { HelpDoc } from "../../editor/document/doc-tabs";
import { licensesText } from "./licenses";

// Every bundled guide, by file name. A language without its own copy gets
// the English one.
const HELP_GUIDES = new Map(
  Object.entries(
    import.meta.glob<string>("./*-guide.*.md", {
      query: "?raw",
      import: "default",
    }),
  ).map(([path, load]) => [
    path,
    lazyModule(`help:${path.slice("./".length, -".md".length)}`, load),
  ]),
);

/** A bundled guide's text in `lang`, or in English without a copy in it. */
export function helpDocContent(doc: HelpDoc, lang: string): Promise<string> {
  if (doc === "licenses") return licensesText();
  return (
    HELP_GUIDES.get(`./${doc}-guide.${lang}.md`) ??
    HELP_GUIDES.get(`./${doc}-guide.en.md`)!
  ).load();
}
