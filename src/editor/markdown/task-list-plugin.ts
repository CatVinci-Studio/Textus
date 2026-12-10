import { $prose, $remark } from "@milkdown/kit/utils";
import { Plugin } from "@milkdown/kit/prose/state";
import { TYPEWRITER_HOLD } from "../modes/typewriter-plugin";
import { taskAt } from "./task-box";

/**
 * Reads `- [ ] ` with nothing after the box as an empty task item, which is
 * how one is saved before its text is typed; GFM would read it as text.
 * Only an unescaped box: `- \[ ]` is text the user wrote.
 */
const EMPTY_TASK = /^\[([ xX])\]$/;

function readEmptyTaskItems(node: MdastNode): void {
  if (node.type === "listItem" && node.checked == null) {
    const paragraph = node.children?.[0];
    const text =
      paragraph?.type === "paragraph" && paragraph.children?.length === 1
        ? paragraph.children[0]
        : null;
    const match =
      text?.type === "text" ? EMPTY_TASK.exec(text.value ?? "") : null;
    const start = text?.position?.start.offset;
    const end = text?.position?.end.offset;
    if (
      match &&
      paragraph &&
      start !== undefined &&
      end !== undefined &&
      end - start === match[0].length
    ) {
      node.checked = match[1] !== " ";
      paragraph.children = [];
    }
  }
  node.children?.forEach(readEmptyTaskItems);
}

interface MdastNode {
  type: string;
  value?: string;
  checked?: boolean | null;
  children?: MdastNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

export const remarkEmptyTaskItems = $remark(
  "remark-empty-task-items",
  () => () => (tree: MdastNode) => readEmptyTaskItems(tree),
);

/**
 * Draws nothing itself (CSS draws the checkbox, out in the list's margin)
 * but toggles `checked` when the box's reach is pressed (task-box.ts). On
 * mousedown, default cancelled, so the caret doesn't move and Typewriter Mode doesn't scroll another item under the
 * pointer; TYPEWRITER_HOLD keeps it from recentring after the edit.
 */
export const taskListClickPlugin = $prose(
  () =>
    new Plugin({
      props: {
        handleDOMEvents: {
          mousedown(view, event) {
            if (event.button !== 0) return false;
            const target = event.target as HTMLElement | null;
            const li = target && taskAt(target, event.clientX, event.clientY);
            if (!li || !view.dom.contains(li)) return false;

            let $pos;
            try {
              $pos = view.state.doc.resolve(view.posAtDOM(li, 0));
            } catch {
              return false;
            }
            for (let depth = $pos.depth; depth > 0; depth--) {
              const node = $pos.node(depth);
              if (node.type.name !== "list_item") continue;
              if (node.attrs.checked == null) return false;
              event.preventDefault();
              view.dispatch(
                view.state.tr
                  .setNodeMarkup($pos.before(depth), undefined, {
                    ...node.attrs,
                    checked: !node.attrs.checked,
                  })
                  .setMeta(TYPEWRITER_HOLD, true),
              );
              return true;
            }
            return false;
          },
        },
      },
    }),
);
