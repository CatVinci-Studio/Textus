/**
 * Where the typing benchmark puts the caret, found in the active editor's
 * document (runs in the page): the first and last paragraph, the middle,
 * the longest paragraph, a list item, a cell of the biggest table, a code
 * block, and the paragraph after a display formula.
 */

export type Place =
  | "start"
  | "middle"
  | "end"
  | "long-paragraph"
  | "list-item"
  | "table-cell"
  | "code-block"
  | "after-math";

export function placeCaret(where: Place): {
  pos: number;
  node: string;
  size: number;
} | null {
  type PMNode = {
    type: { name: string };
    nodeSize: number;
    childCount: number;
    child: (i: number) => PMNode;
    textContent: string;
    isTextblock: boolean;
    content: { size: number };
    descendants: (
      f: (n: PMNode, pos: number, parent: PMNode | null) => boolean | void,
    ) => void;
    resolve: (pos: number) => unknown;
  };
  const view = (window as unknown as Record<string, unknown>).__pmView as {
    state: {
      doc: PMNode;
      tr: { setSelection: (s: unknown) => { scrollIntoView: () => unknown } };
      selection: { constructor: { near: (p: unknown) => unknown } };
    };
    dispatch: (tr: unknown) => void;
    focus: () => void;
    domAtPos: (pos: number) => { node: Node };
  };
  const { doc } = view.state;
  // Top-level children with their positions.
  const tops: { node: PMNode; pos: number }[] = [];
  let at = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const node = doc.child(i);
    tops.push({ node, pos: at });
    at += node.nodeSize;
  }
  const isPara = (n: PMNode) =>
    n.type.name === "paragraph" && n.textContent.length > 20;
  const endOf = (t: { node: PMNode; pos: number }) =>
    t.pos + t.node.nodeSize - 1;
  const fromMiddle = <T>(list: T[]) => list[Math.floor(list.length / 2)];
  let pos = -1;
  let size = 0;
  let node = "";
  const pick = (p: number, n: PMNode) => {
    pos = p;
    node = n.type.name;
    size = n.textContent.length;
  };
  // A document without such a block (a novel has no tables): null.
  try {
    switch (where) {
      case "start": {
        const t = tops.find((t) => isPara(t.node))!;
        pick(endOf(t), t.node);
        break;
      }
      case "end": {
        const t = [...tops].reverse().find((t) => isPara(t.node))!;
        pick(endOf(t), t.node);
        break;
      }
      case "middle": {
        const t = tops
          .slice(Math.floor(tops.length / 2))
          .find((t) => isPara(t.node))!;
        pick(endOf(t), t.node);
        break;
      }
      case "long-paragraph": {
        const t = tops.reduce((a, b) =>
          b.node.type.name === "paragraph" &&
          b.node.textContent.length > a.node.textContent.length
            ? b
            : a,
        );
        // In its middle, not at an edge.
        pick(t.pos + 1 + Math.floor(t.node.content.size / 2), t.node);
        break;
      }
      case "list-item": {
        const lists = tops.filter((t) => /list/.test(t.node.type.name));
        const t = fromMiddle(lists);
        t.node.descendants((n, p) => {
          if (pos < 0 && n.type.name === "paragraph")
            pick(t.pos + 1 + p + n.nodeSize - 1, n);
          return pos < 0;
        });
        break;
      }
      case "table-cell": {
        const t = tops
          .filter((t) => t.node.type.name === "table")
          .reduce((a, b) => (b.node.childCount > a.node.childCount ? b : a));
        // A cell in the middle row, its second column.
        let rows = 0;
        const want = Math.floor(t.node.childCount / 2);
        t.node.descendants((n, p) => {
          if (pos >= 0) return false;
          if (/row/.test(n.type.name)) {
            rows++;
            return rows - 1 === want;
          }
          if (/cell|header/.test(n.type.name)) {
            pick(t.pos + 1 + p + n.nodeSize - 2, t.node);
            size = t.node.childCount;
            return false;
          }
          return true;
        });
        break;
      }
      case "code-block": {
        const blocks = tops.filter(
          (t) =>
            t.node.type.name === "code_block" &&
            !/mermaid/.test(
              String(
                (t.node as unknown as { attrs: { language?: string } }).attrs
                  .language,
              ),
            ),
        );
        const t = fromMiddle(blocks);
        pick(t.pos + 1 + Math.floor(t.node.content.size / 2), t.node);
        break;
      }
      case "after-math": {
        const i = tops.findIndex(
          (t, i) =>
            i > tops.length / 2 &&
            t.node.type.name === "math_block" &&
            isPara(tops[i + 1]?.node ?? t.node),
        );
        const t = tops[i + 1];
        pick(endOf(t), t.node);
        break;
      }
    }
  } catch {
    return null;
  }
  if (pos < 0) return null;
  const tr = view.state.tr.setSelection(
    view.state.selection.constructor.near(doc.resolve(pos)),
  );
  view.dispatch(tr.scrollIntoView());
  view.focus();
  // Scrolled to as the outline does: the caret's block into the middle.
  const dom = view.domAtPos(pos).node;
  (dom instanceof Element ? dom : dom.parentElement)?.scrollIntoView({
    block: "center",
  });
  return { pos, node, size };
}
