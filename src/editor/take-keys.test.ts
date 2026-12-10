// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import type { EditorView } from "@milkdown/kit/prose/view";
import { ownScroller } from "../ui/scroll/scroll-owner";
import { takeKeys } from "./take-keys";
import { standIn } from "../platform/utils/stand-in";

afterEach(() => document.body.replaceChildren());

it("gives an editor the keys with its page where the reader has it", () => {
  const scroller = document.createElement("div");
  const dom = document.createElement("div");
  scroller.append(dom);
  document.body.append(scroller);
  let top = 1000;
  Object.defineProperties(scroller, {
    scrollTop: { get: () => top, set: (v: number) => (top = v) },
    scrollHeight: { get: () => 10_000 },
    clientHeight: { get: () => 500 },
  });
  const stop = ownScroller(scroller, { blocks: () => null });
  // WebKit, taking the focus, scrolls to the caret it had before.
  const view = standIn<EditorView>({
    dom,
    focus: () => {
      top = 4000;
      scroller.dispatchEvent(new Event("scroll"));
    },
  });
  takeKeys(view);
  expect(top).toBe(1000);
  stop();
});
