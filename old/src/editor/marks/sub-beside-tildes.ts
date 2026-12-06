import { SUBSCRIPT_TEXT } from "./script-syntax";

/**
 * A subscript against a strikethrough's tildes (`~~a H~~~2~`, `~~H~2~~~`)
 * doesn't read back: a subscript opens only after a letter and closes only
 * before something else than `~`. There it is written `<sub>2</sub>`, and
 * read back as a subscript where it stands against tildes; a `<sub>`
 * written anywhere else stays the HTML it was.
 */

interface Node {
  type: string;
  value?: unknown;
  data?: unknown;
  children?: Node[];
}

const OPEN = "<sub>";
const CLOSE = "</sub>";

/** Whether `node` is written with a tilde at its `end`: a strikethrough or
 *  subscript, or text with one there. */
function tildeAt(node: Node | undefined, end: "first" | "last"): boolean {
  if (!node) return false;
  if (node.type === "delete") return true;
  const value = node.type === "text" ? String(node.value ?? "") : "";
  return end === "first" ? value.startsWith("~") : value.endsWith("~");
}

const isSubscript = (node: Node) =>
  node.type === "delete" &&
  (node.data as { subscript?: boolean } | undefined)?.subscript === true;

const textOf = (node: Node): string =>
  node.type === "text"
    ? String(node.value ?? "")
    : (node.children ?? []).map(textOf).join("");

/** Before writing: each subscript against tildes as `<sub>...</sub>`. */
export function subscriptsAsTags(node: Node): void {
  const children = node.children;
  if (!children) return;
  const strike = node.type === "delete";
  children.forEach(subscriptsAsTags);
  for (let i = children.length - 1; i >= 0; i--) {
    const child = children[i];
    if (!isSubscript(child) || !SUBSCRIPT_TEXT.test(textOf(child))) continue;
    const against =
      tildeAt(children[i - 1], "last") ||
      tildeAt(children[i + 1], "first") ||
      (strike && (i === 0 || i === children.length - 1));
    if (against)
      children.splice(
        i,
        1,
        { type: "html", value: OPEN },
        { type: "text", value: textOf(child) },
        { type: "html", value: CLOSE },
      );
  }
}

/** After reading: `<sub>2</sub>` against tildes as the subscript it was
 *  written for. */
export function tagsAsSubscripts(node: Node): void {
  const children = node.children;
  if (!children) return;
  children.forEach(tagsAsSubscripts);
  const strike = node.type === "delete";
  for (let i = 0; i + 2 < children.length; i++) {
    const [open, text, close] = children.slice(i, i + 3);
    if (
      open.type !== "html" ||
      open.value !== OPEN ||
      text.type !== "text" ||
      !SUBSCRIPT_TEXT.test(String(text.value ?? "")) ||
      close.type !== "html" ||
      close.value !== CLOSE
    )
      continue;
    const against =
      tildeAt(children[i - 1], "last") ||
      tildeAt(children[i + 3], "first") ||
      (strike && (i === 0 || i + 3 === children.length));
    if (!against) continue;
    children.splice(i, 3, {
      type: "delete",
      data: { tildes: 1, subscript: true },
      children: [{ type: "text", value: text.value }],
    });
  }
}
