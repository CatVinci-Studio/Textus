// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "@milkdown/kit/core";
import { createTestEditor } from "./editor-test-kit";
import { ownScroller } from "../ui/scroll/scroll-owner";
import { standIn } from "../platform/utils/stand-in";
import { editorViewCtx } from "@milkdown/kit/core";
import { configChange } from "./config-channel";

const render = vi.hoisted(() =>
  vi.fn(async (...args: [id: string, code?: string]) => ({
    svg: `<svg id="${args[0]}"></svg>`,
  })),
);
vi.mock("mermaid", () => ({ default: { initialize() {}, render } }));
const css = (globalThis.CSS ?? {}) as { escape?: (value: string) => string };
css.escape ??= (value) => value.replace(/["\\]/g, "\\$&");
(globalThis as { CSS?: unknown }).CSS = css;
Object.defineProperty(HTMLElement.prototype, "clientWidth", {
  configurable: true,
  get: () => 800,
});
class LaidOut {
  constructor(private callback: (entries: unknown[]) => void) {}
  observe(target: Element) {
    setTimeout(() => this.callback([{ target, contentRect: { width: 800 } }]));
  }
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", LaidOut);

// The heavy views' watch, driven by hand: what comes near the screen.
const watched: { el: Element; near: () => void }[] = [];
class Near {
  constructor(private callback: IntersectionObserverCallback) {}
  observe(el: Element) {
    watched.push({
      el,
      near: () =>
        this.callback(
          [{ isIntersecting: true, target: el } as IntersectionObserverEntry],
          standIn<IntersectionObserver>(this),
        ),
    });
  }
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("IntersectionObserver", Near);

const editors: Editor[] = [];
afterEach(async () => {
  await Promise.all(editors.splice(0).map((editor) => editor.destroy()));
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("diagrams in a short document", () => {
  it("are drawn as each comes near the screen, by the views' one watch", async () => {
    const scroller = document.createElement("div");
    scroller.className = "editor-scroll";
    document.body.append(scroller);
    const unown = ownScroller(scroller, { blocks: () => scroller });
    // The editor opened inside the owned scroller, as a tab's is.
    vi.spyOn(document.body, "appendChild").mockImplementationOnce(
      <T extends Node>(el: T) => scroller.appendChild(el),
    );
    const doc =
      "```mermaid\ngraph LR\n  N1 --> M1\n```\n\nText\n\n```mermaid\ngraph LR\n  N2 --> M2\n```\n";
    editors.push(await createTestEditor(doc, { diagramEngine: "mermaid" }));
    await settle();
    expect(render).not.toHaveBeenCalled();
    const waiting = watched.filter((w) =>
      w.el.classList.contains("mermaid-waiting"),
    );
    expect(waiting).toHaveLength(2);
    waiting[0]!.near();
    await vi.waitFor(() => expect(render).toHaveBeenCalledTimes(1));
    expect(String(render.mock.calls[0]![1])).toContain("N1");
    unown();
  });
});

describe("the diagram settings", () => {
  it("reach the diagrams as the editor's one config transaction", async () => {
    const editor = await createTestEditor(
      "```mermaid\ngraph LR\n  S --> T\n```\n",
      {
        diagramEngine: "mermaid",
      },
    );
    editors.push(editor);
    const view = editor.action((ctx) => ctx.get(editorViewCtx));
    const drawn = () => {
      const plugin = view.state.plugins.find((p) =>
        String((p.spec.key as { key?: string } | undefined)?.key).startsWith(
          "mermaid-preview",
        ),
      )!;
      return (plugin.getState(view.state) as { set: unknown }).set;
    };
    const before = drawn();
    view.dispatch(view.state.tr.setMeta("unrelated", true));
    expect(drawn()).toBe(before);
    view.dispatch(configChange(view.state, ["enableMermaid"]));
    expect(drawn()).not.toBe(before);
  });
});
