// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  installScrollWriteCounter,
  scrollWriteLog,
  writerOf,
  type ScrollWrites,
} from "./scroll-writes";

describe("scroll write counter", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("counts writes per scroller per frame", () => {
    let frame = 1;
    const log = scrollWriteLog(() => frame);
    const tab = document.createElement("div");
    tab.dataset.tabId = "t1";
    const scroller = document.createElement("div");
    scroller.className = "editor-scroll";
    tab.append(scroller);
    const other = document.createElement("div");
    document.body.append(tab, other);

    log.note(scroller, "ignored, not started");
    log.start();
    log.note(scroller, "zoomHold");
    log.note(scroller, "pictureHold");
    log.note(other, "zoomHold");
    frame = 2;
    log.note(scroller, "zoomHold");
    const report = log.stop();

    expect(report.maxPerFrame).toBe(2);
    expect(report.frames).toContainEqual({
      frame: 1,
      scroller: "div.editor-scroll@t1",
      count: 2,
      writers: ["zoomHold", "pictureHold"],
    });
    expect(report.byWriter).toEqual({ zoomHold: 3, pictureHold: 1 });
  });

  it("names the writer from a V8 or JSC stack", () => {
    expect(
      writerOf(
        "Error\n    at note (http://x/src/dev/scroll-writes.ts:1:1)\n    at holdRendered (http://x/assets/zoom-hold.ts?v=1:40:7)",
        1,
      ),
    ).toBe("holdRendered (zoom-hold.ts:40)");
    expect(
      writerOf(
        "note@textus-runner://app/assets/bench.js:1:1\nresized@textus-runner://app/assets/bench.js:812:20",
        1,
      ),
    ).toBe("resized (bench.js:812)");
  });

  it("sees writes through the setter and the scroll methods once installed", () => {
    // jsdom has the setter but not the method.
    Element.prototype.scrollTo ??= () => {};
    installScrollWriteCounter();
    const writes = (window as unknown as { __scrollWrites: ScrollWrites })
      .__scrollWrites;
    const scroller = document.createElement("div");
    document.body.append(scroller);
    writes.start();
    scroller.scrollTop = 40;
    scroller.scrollTo(0, 80);
    const report = writes.stop();
    expect(report.frames.map((row) => row.count)).toEqual([2]);
    expect(Object.keys(report.byWriter).join()).toMatch(/scroll-writes\.test/);
    // Still the engine's own setter underneath.
    scroller.scrollTop = 10;
    expect(writes.stop().frames).toEqual([]);
  });
});
