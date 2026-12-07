import { countWords } from "../../../platform/utils/word-count";
import { splitFrontmatter } from "../../../platform/utils/frontmatter";
import { withParams } from "./api-params";

/** Text as the app reads it, for plugins: the status bar's word count, a
 *  note's front matter split from its body, YAML read and written in full.
 *  No permission: plain text in, plain values out. */
export function textHandlers() {
  return {
    "text.count": withParams({ markdown: "string" }, ({ markdown }) =>
      countWords(markdown),
    ),
    "text.splitFrontmatter": withParams({ text: "string" }, ({ text }) =>
      splitFrontmatter(text),
    ),
    "text.parseYaml": withParams({ yaml: "string" }, async ({ yaml }) =>
      (await import("../../../platform/utils/frontmatter-yaml")).parseYamlFull(
        yaml,
      ),
    ),
    "text.stringifyYaml": withParams({ value: "unknown" }, async ({ value }) =>
      (
        await import("../../../platform/utils/frontmatter-yaml")
      ).stringifyYamlFull(value),
    ),
  };
}
