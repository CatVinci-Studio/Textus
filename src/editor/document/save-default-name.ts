import { splitFrontmatter } from "../../platform/utils/frontmatter";
import { THEMATIC_BREAK, eachLine } from "../../platform/utils/markdown-lines";
import { headingsOf } from "../../platform/utils/markdown-headings";
import { plainInline } from "../../platform/utils/markdown-plain";
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

function plainMarkdownText(text: string): string {
  return plainInline(
    text
      .replace(/\s+#+\s*$/, "")
      .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
      .replace(/<[^>]+>/g, ""),
  ).trim();
}

/** The lines after any front matter, each with whether it is code (or an
 *  HTML comment). */
function bodyLines(markdown: string): { line: string; code: boolean }[] {
  const { body } = splitFrontmatter(markdown.replace(/\r\n?/g, "\n"));
  const lines: { line: string; code: boolean }[] = [];
  eachLine(body, (line, _index, code) => lines.push({ line, code }), {
    comments: true,
  });
  return lines;
}

/** The first level-one heading with any text, as the editor reads them. */
export function firstLevelOneHeading(markdown: string): string | null {
  for (const { level, text } of headingsOf(markdown.replace(/\r\n?/g, "\n"))) {
    const heading = level === 1 ? plainMarkdownText(text) : "";
    if (heading) return heading;
  }
  return null;
}

/** Finds the first visible, non-empty body line when no H1 is available. */
export function firstContentLine(markdown: string): string | null {
  for (const { line, code } of bodyLines(markdown)) {
    const trimmed = line.trim();
    if (code || !trimmed) continue;
    if (/^ {0,3}={2,}[ \t]*$/.test(line) || THEMATIC_BREAK.test(line)) continue;
    if (/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*$/.test(line)) continue;

    const withoutBlockMarkers = line
      .replace(/^ {0,3}(?:#{1,6}[ \t]+)?/, "")
      .replace(/^(?:[ \t]*>[ \t]*)+/, "")
      .replace(/^[ \t]*(?:[-+*]|\d+[.)])[ \t]+/, "");
    const content = plainMarkdownText(withoutBlockMarkers);
    if (content) return content;
  }
  return null;
}

/** Produces one cross-platform-safe Markdown filename for a native dialog. */
export function markdownFilename(title: string, fallback: string): string {
  let stem = title.normalize("NFC").replace(/[<>:"/\\|?*]/g, "-");
  stem = [...stem]
    .map((character) => (character.charCodeAt(0) <= 31 ? "-" : character))
    .join("")
    .replace(/\s+/g, " ")
    .replace(/-+/g, "-")
    .replace(/[. ]+$/g, "")
    .trim();
  if (/\.md$/i.test(stem)) stem = stem.slice(0, -3).replace(/[. ]+$/g, "");
  if (!stem) stem = fallback;
  if (WINDOWS_RESERVED_NAME.test(stem)) stem = `_${stem}`;
  stem = [...stem]
    .slice(0, 100)
    .join("")
    .replace(/[. ]+$/g, "");
  return `${stem || fallback}.md`;
}

export function defaultMarkdownFilename(
  markdown: string,
  fallback: string,
  useHeading: boolean,
): string {
  const title = useHeading
    ? (firstLevelOneHeading(markdown) ?? firstContentLine(markdown))
    : null;
  return markdownFilename(title ?? fallback, fallback);
}
