// @vitest-environment jsdom
import { expect, it } from "vitest";
import { Schema } from "@milkdown/kit/prose/model";
import { EditorState } from "@milkdown/kit/prose/state";
import { EditorView } from "@milkdown/kit/prose/view";
import { streamFollow } from "./stream-follow-plugin";

it("doesn't look through the page for writing while nothing is proposed", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "paragraph+" },
      paragraph: { content: "text*", toDOM: () => ["p", 0] },
      text: {},
    },
  });
  const view = new EditorView(document.createElement("div"), {
    state: EditorState.create({ schema, plugins: [streamFollow()] }),
  });
  let looked = 0;
  const query = view.dom.querySelector.bind(view.dom);
  view.dom.querySelector = ((selector: string) => {
    looked++;
    return query(selector);
  }) as typeof view.dom.querySelector;
  for (let i = 0; i < 10; i++) view.dispatch(view.state.tr.insertText("x"));
  expect(view.state.doc.textContent).toBe("xxxxxxxxxx");
  expect(looked).toBe(0);
  view.destroy();
});

it("stops following once the reader scrolls up, whatever moved the page", async () => {
  const { vi } = await import("vitest");
  const { pendingEditKey } = await import("./pending-types");
  const { ownScroller } = await import("../../engine/scroll/scroll-owner");
  vi.spyOn(pendingEditKey, "getState").mockReturnValue({
    previews: [{}],
  } as never);
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
    frames.push(cb),
  );
  vi.stubGlobal("cancelAnimationFrame", () => {});
  const schema = new Schema({
    nodes: {
      doc: { content: "paragraph+" },
      paragraph: {
        content: "text*",
        toDOM: () => ["p", { class: "pending-insert-typing" }, 0],
      },
      text: {},
    },
  });
  const scroller = document.createElement("div");
  scroller.className = "editor-scroll";
  document.body.append(scroller);
  let top = 1000;
  Object.defineProperties(scroller, {
    scrollTop: { get: () => top, set: (v: number) => (top = v) },
    scrollHeight: { get: () => 10_000 },
    clientHeight: { get: () => 500 },
  });
  scroller.getBoundingClientRect = () =>
    ({ top: 0, bottom: 500, height: 500 }) as DOMRect;
  const stop = ownScroller(scroller, { blocks: () => null });
  const place = document.createElement("div");
  scroller.append(place);
  // The writing's bottom: on screen at first, then growing below it.
  let edge = 480;
  const view = new EditorView(place, {
    state: EditorState.create({ schema, plugins: [streamFollow()] }),
  });
  view.dom.querySelector("p")!.getBoundingClientRect = () =>
    ({ top: edge - 20, bottom: edge, height: 20 }) as DOMRect;
  view.dispatch(view.state.tr.insertText("x"));
  // The reader scrolls up with nothing the page heard first (VoiceOver,
  // a scrollbar dragged by another tool).
  top = 900;
  edge = 580;
  scroller.dispatchEvent(new Event("scroll"));
  for (let i = 0; i < 5; i++)
    for (const frame of frames.splice(0)) frame(i * 16);
  expect(top).toBe(900);
  view.destroy();
  stop();
  vi.unstubAllGlobals();
});
