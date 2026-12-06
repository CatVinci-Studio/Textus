// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeViews, openView } from "../editor-view-kit";

afterEach(closeViews);
// jsdom lays nothing out.
document.elementFromPoint ??= () => null;

describe("a double click on a bold word", () => {
  it("selects the word under the first press whenever the browser counts two", async () => {
    const t = await openView("one **bold** two");
    const at = t.caretAt("bold", 2);
    vi.spyOn(t.view, "posAtCoords").mockReturnValue({ pos: at, inside: -1 });
    const press = (detail: number, clientX: number) =>
      t.view.dom.dispatchEvent(
        new MouseEvent("mousedown", {
          detail,
          clientX,
          clientY: 10,
          button: 0,
          bubbles: true,
          cancelable: true,
        }),
      );
    press(1, 100);
    // The second press farther than a fixed slop: the system's own
    // distance said it was a double click.
    press(2, 112);
    const { from, to } = t.view.state.selection;
    expect(t.view.state.doc.textBetween(from, to)).toBe("bold");
  });
});
