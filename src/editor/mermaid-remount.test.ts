// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { editorViewCtx, type Editor } from "@milkdown/kit/core";
import { createTestEditor } from "./editor-test-kit";

const render = vi.hoisted(() =>
  vi.fn(async (id: string) => ({ svg: `<svg id="${id}"></svg>` })),
);
vi.mock("mermaid", () => ({ default: { initialize() {}, render } }));
const css = (globalThis.CSS ?? {}) as { escape?: (value: string) => string };
css.escape ??= (value) => value.replace(/["\\]/g, "\\$&");
(globalThis as { CSS?: unknown }).CSS = css;

// Laid out as a column: jsdom has no layout, and an editor of no width
// waits to be shown before it draws.
Object.defineProperty(HTMLElement.prototype, "clientWidth", {
  configurable: true,
  get: () => 800,
});

// The browser reports a new editor laid out a frame or so after it is
// made: until then, what it shows is what its first state decorated.
let layoutsDue = 0;
class LaidOut {
  constructor(private callback: (entries: unknown[]) => void) {}
  observe(target: Element) {
    layoutsDue++;
    setTimeout(() => {
      layoutsDue--;
      this.callback([{ target, contentRect: { width: 800 } }]);
    }, 100);
  }
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", LaidOut);

const DOC = "Before\n\n```mermaid\ngraph LR\n  A --> B\n```\n\nAfter\n";
const editors: Editor[] = [];
afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
});

const shown = (editor: Editor) =>
  editor.action((ctx) =>
    ctx.get(editorViewCtx).dom.querySelector(".mermaid-preview"),
  );

// The first pass runs when the layout is reported; a drawing it finds
// cached it takes at once, and one it has to draw it asks for within the
// same turn of the event loop (the drawing module is loaded by then).
const firstPass = async () => {
  await vi.waitFor(() => expect(layoutsDue).toBe(0));
  await new Promise((resolve) => setImmediate(resolve));
};

describe("a diagram in a tab made again", () => {
  it("shows its drawing at once, not its source and then the drawing", async () => {
    const first = await createTestEditor(DOC, { diagramEngine: "mermaid" });
    editors.push(first);
    await vi.waitFor(() => expect(shown(first)).not.toBeNull());
    expect(render).toHaveBeenCalledTimes(1);
    await first.destroy();
    editors.length = 0;

    const again = await createTestEditor(DOC, { diagramEngine: "mermaid" });
    editors.push(again);
    expect(shown(again)).not.toBeNull();
    // Its first pass finds the same drawing: nothing drawn twice.
    await firstPass();
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("gives each open tab's copy of a drawing ids of its own", async () => {
    const doc = DOC.replace("A --> B", "C --> D");
    const front = await createTestEditor(doc, { diagramEngine: "mermaid" });
    editors.push(front);
    await vi.waitFor(() => expect(shown(front)).not.toBeNull());
    const back = await createTestEditor(doc, { diagramEngine: "mermaid" });
    editors.push(back);
    await firstPass();
    const id = (editor: Editor) =>
      editor.action(
        (ctx) =>
          ctx.get(editorViewCtx).dom.querySelector(".mermaid-preview svg")?.id,
      );
    // One id twice in the window: arrowheads pointed at the hidden tab's
    // markers, and its styles applied to both.
    expect(id(back)).toMatch(/^mermaid-preview-/);
    expect(id(back)).not.toBe(id(front));
  });
});
