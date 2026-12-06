// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { closeViews, openView } from "../editor-view-kit";
import { insertTable } from "./insert-table";
import { DOMParser, DOMSerializer } from "@milkdown/kit/prose/model";

afterEach(closeViews);

describe("a new table", () => {
  it("is saved with no column alignment", async () => {
    const t = await openView("above\n");
    t.caretAtEnd();
    insertTable((fn) => t.editor.action(fn), 2, 2);
    expect(t.markdown()).toMatch(/\| -+ \| -+ \|/);
    expect(t.markdown()).not.toContain(":-");
    // Copied and pasted inside the editor, still none.
    const { schema, doc } = t.view.state;
    const box = document.createElement("div");
    box.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content));
    const back = DOMParser.fromSchema(schema).parse(box);
    back.descendants((node) => {
      if (
        node.type.spec.tableRole?.includes("cell") ||
        node.type.spec.tableRole === "header_cell"
      )
        expect(node.attrs.alignment).toBeNull();
    });
  });

  it("puts the caret in its first cell", async () => {
    const t = await openView("above\n");
    t.caretAtEnd();
    insertTable((fn) => t.editor.action(fn), 2, 2);
    const $cell = t.view.state.selection.$from;
    expect($cell.node($cell.depth - 1).type.spec.tableRole).toMatch(/cell/);
  });
});
