import { FRONTMATTER } from "./frontmatter";
/** Blockquote and list markers a fence may sit behind, as in `2. ```` or
 *  `> ~~~`; they are stripped before looking for the fence itself. */
export const CONTAINER_PREFIX =
  /^(?:[ \t]*(?:>|[-+*]|\d{1,9}[.)])(?=[ \t]|$)[ \t]?)*[ \t]*/;
const FENCE = /^(`{3,}|~{3,})(.*)$/;
const COMMENT_OPEN = /^ {0,3}<!--/;

/**
 * Each line of `markdown` with whether it is code: inside a fenced block or
 * one of its fences - and, for a whole document (`frontMatter`), in the
 * front matter at its top (YAML, whose `#` starts a comment, not a
 * heading); a fragment's leading `---` lines are its own. As in CommonMark, a fence closes only on a run of the
 * same character at least as long as the one that opened it, with nothing
 * after it - so ``` inside ~~~ stays code. With `comments`, a `<!-- -->`
 * block counts as code too: an HTML block, never prose or a fence.
 */
export function eachLine(
  markdown: string,
  /** `math`: the line is a `$$` block's, its fences included. */
  visit: (line: string, index: number, code: boolean, math?: boolean) => void,
  /** `$$` blocks count as code too: maths, kept whole. */
  { math = false, frontMatter = false, comments = false } = {},
): void {
  let fence: string | null = null;
  let comment = false;
  const head = frontMatter ? (FRONTMATTER.exec(markdown)?.[0] ?? "") : "";
  const yamlLines = head ? head.replace(/\n$/, "").split("\n").length : 0;
  markdown.split("\n").forEach((line, index) => {
    if (index < yamlLines) return visit(line, index, true);
    if (comments && !fence) {
      if (comment) {
        comment = !line.includes("-->");
        return visit(line, index, true);
      }
      // `<!-->` and `<!--->` close where they open, as in CommonMark.
      if (COMMENT_OPEN.test(line)) {
        comment = !line.slice(line.indexOf("<!--") + 2).includes("-->");
        return visit(line, index, true);
      }
    }
    const bare = line.replace(CONTAINER_PREFIX, "");
    if (math && (fence === "$$" || (!fence && bare.startsWith("$$")))) {
      const rest = bare.trimEnd();
      // Opened, closed on a line ending in $$; `$$x$$` closes itself,
      // words after it or not.
      if (fence) {
        if (rest.endsWith("$$")) fence = null;
      } else if (!rest.slice(2).includes("$$")) {
        fence = "$$";
      }
      return visit(line, index, true, true);
    }
    const found = FENCE.exec(bare);
    if (fence) {
      if (
        found &&
        found[1][0] === fence[0] &&
        found[1].length >= fence.length &&
        found[2].trim() === ""
      )
        fence = null;
      return visit(line, index, true);
    }
    // A backtick fence's info string can't hold a backtick: ```a``` is code.
    if (found && !(found[1][0] === "`" && found[2].includes("`"))) {
      fence = found[1];
      return visit(line, index, true);
    }
    visit(line, index, false);
  });
}

/** A thematic break: three or more -, * or _, spaces between allowed. */
export const THEMATIC_BREAK =
  /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
