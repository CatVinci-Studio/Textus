import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const clock = vi.hoisted(() => ({
  moving: false,
  settled: new Set<() => void>(),
}));
vi.mock("../frame/clock", () => ({
  frameClock: {
    moving: () => clock.moving,
    onSettled: (cb: () => void) => {
      clock.settled.add(cb);
      return () => clock.settled.delete(cb);
    },
  },
}));

import { FrameLoop } from "./frame-loop";

let frames: FrameRequestCallback[] = [];
const frame = () => {
  for (const cb of frames.splice(0)) cb(0);
};

beforeEach(() => {
  frames = [];
  clock.moving = false;
  clock.settled.clear();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
    frames.push(cb),
  );
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => vi.unstubAllGlobals());

function loop(paused = () => false) {
  const log: string[] = [];
  const made = new FrameLoop({
    paused,
    held: (write) => {
      log.push("hold");
      write();
      log.push("held");
    },
  });
  return { made, log };
}

describe("a page's frame of drawing", () => {
  it("reads every job before any writes, and writes them in one held change", () => {
    const { made, log } = loop();
    for (const name of ["lazy blocks", "formulas", "diagrams"])
      made.ask(() => {
        log.push(`read ${name}`);
        return () => log.push(`write ${name}`);
      });
    frame();
    expect(log).toEqual([
      "read lazy blocks",
      "read formulas",
      "read diagrams",
      "hold",
      "write lazy blocks",
      "write formulas",
      "write diagrams",
      "held",
    ]);
  });

  it("holds nothing when no job writes", () => {
    const { made, log } = loop();
    made.ask(() => null);
    frame();
    expect(log).toEqual([]);
  });

  it("runs a job asked for twice once", () => {
    const { made } = loop();
    const job = vi.fn(() => null);
    made.ask(job);
    made.ask(job);
    frame();
    expect(job).toHaveBeenCalledOnce();
  });

  it("waits while the window's islands move, and runs once they settle", () => {
    const { made } = loop();
    const job = vi.fn(() => null);
    clock.moving = true;
    made.ask(job);
    frame();
    expect(job).not.toHaveBeenCalled();
    clock.moving = false;
    for (const cb of clock.settled) cb();
    frame();
    expect(job).toHaveBeenCalledOnce();
  });

  it("keeps its jobs through a pause until resumed", () => {
    let paused = true;
    const { made } = loop(() => paused);
    const job = vi.fn(() => null);
    made.ask(job);
    frame();
    expect(job).not.toHaveBeenCalled();
    paused = false;
    made.resume();
    frame();
    expect(job).toHaveBeenCalledOnce();
  });
});

describe("a change of the page before the frame", () => {
  it("passes the frame's turn to the next: one write before a paint, reads of the page as changed", () => {
    const { made, log } = loop();
    made.ask(() => () => log.push("drawn"));
    // A pinch landing at its gesture's end, held at once.
    made.changed();
    frame();
    expect(log).toEqual([]);
    frame();
    expect(log).toEqual(["hold", "drawn", "held"]);
  });
});
