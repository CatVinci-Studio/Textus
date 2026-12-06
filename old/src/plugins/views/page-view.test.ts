// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { setWindowZoom, zoomChange } from "../../engine/zoom/tab-zoom";
import { documentWidth, FrameView, pageView, viewMessage } from "./page-view";

const view = {
  css: ":root{}",
  dark: false,
  zoom: 1,
  scale: 1,
  ratio: 1,
  sourceRoom: 0,
  maxHeight: 0,
};

describe("a page's view", () => {
  it("is sent only for a change, its theme only when that changed", () => {
    expect(viewMessage(view, { ...view }, 2)).toBeNull();
    expect(viewMessage(view, { ...view, zoom: 1.5, ratio: 1.5 }, 2)).toEqual({
      seq: 2,
      zoom: 1.5,
      scale: 1,
      ratio: 1.5,
      sourceRoom: 0,
      maxHeight: 0,
    });
    expect(viewMessage(view, { ...view, dark: true }, 3)).toMatchObject({
      css: ":root{}",
      dark: true,
    });
  });

  it("goes to a block's page once for a zoom, in the task that zooms", async () => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const spec = () => ({ kind: "codeBlock" as const });
    const frameView = new FrameView(frame, spec, pageView(spec(), frame));
    const sent: unknown[] = [];
    frameView.connecting();
    frameView.connected({
      notify: (method, params) => sent.push([method, params]),
      call: async () => undefined as never,
      close: () => {},
    });
    zoomChange(() => setWindowZoom(1.2));
    zoomChange(() => setWindowZoom(1.4));
    await Promise.resolve();
    expect(sent).toEqual([
      [
        "view",
        // The source button's room in the page's px, shrunk by its zoom.
        {
          seq: 2,
          zoom: 1.4,
          scale: 1,
          ratio: 1.4,
          sourceRoom: 44 / 1.4,
          maxHeight: 0,
        },
      ],
    ]);
    frameView.stop();
    setWindowZoom(1);
  });

  it("tells a block's page its height limit in its own px, again as the window resizes", async () => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    let limit = 600;
    const spec = () => ({
      kind: "codeBlock" as const,
      maxHeight: () => limit,
    });
    setWindowZoom(1.5);
    expect(pageView(spec(), frame).maxHeight).toBeCloseTo(400);
    const frameView = new FrameView(frame, spec, pageView(spec(), frame));
    const sent: { maxHeight: number }[] = [];
    frameView.connecting();
    frameView.connected({
      notify: (_method, params) => sent.push(params as { maxHeight: number }),
      call: async () => undefined as never,
      close: () => {},
    });
    limit = 900;
    window.dispatchEvent(new Event("resize"));
    await Promise.resolve();
    expect(sent.map((m) => m.maxHeight)).toEqual([600]);
    frameView.stop();
    setWindowZoom(1);
    frame.remove();
  });

  it("takes the width a block's page asks for into the document's px, at any zoom", () => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const block = { kind: "codeBlock" as const };
    for (const zoom of [1, 1.5]) {
      setWindowZoom(zoom);
      // Its root zoomed by the document: its px are the document's.
      expect(documentWidth(block, frame, 800)).toBeCloseTo(800);
      // Its fence's own size draws it smaller.
      expect(
        documentWidth({ ...block, fenceZoom: 0.8 }, frame, 800),
      ).toBeCloseTo(640);
      // At the screen's px, a text scale's page is out of the zoom.
      expect(
        documentWidth({ ...block, zoom: "scale" }, frame, 800),
      ).toBeCloseTo(800 / zoom);
    }
    setWindowZoom(1);
    frame.remove();
  });
});
