// @vitest-environment jsdom
import { expect, it } from "vitest";
import { Scope } from "../platform/utils/scope";
import { standIn } from "../platform/utils/stand-in";
import type { EditorView } from "@milkdown/kit/prose/view";
import { diagramWidget } from "./mermaid-widget";

it("hangs the enlarge button on the block, not on the box that scrolls sideways", () => {
  const view = standIn<EditorView>({ dom: document.createElement("div") });
  const scope = new Scope("test");
  const block = diagramWidget(view, () => 0, scope, "<svg></svg>", {
    fold: "k",
    source: "gantt",
    near: () => {},
  });
  const button = block.querySelector(".mermaid-zoom");
  expect(button?.parentElement).toBe(block);
  expect(block.querySelector(".mermaid-preview .mermaid-zoom")).toBeNull();
  scope.dispose();
});
