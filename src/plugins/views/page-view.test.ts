// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { setWindowZoom, zoomChange } from "../../engine/zoom/tab-zoom";
import { FrameView, pageView, viewMessage } from "./page-view";

const view = {
  css: ":root{}",
  dark: false,
  zoom: 1,
  scale: 1,
  ratio: 1,
  sourceRoom: 0,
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
        { seq: 2, zoom: 1.4, scale: 1, ratio: 1.4, sourceRoom: 44 / 1.4 },
      ],
    ]);
    frameView.stop();
    setWindowZoom(1);
  });
});
